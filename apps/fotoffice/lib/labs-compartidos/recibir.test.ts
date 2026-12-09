import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ListaLab, RenglonCompartido } from "./tipos";

/**
 * Base falsa, sólo con lo que usa `recibir.ts`: filtros por igualdad, `in`, `not: null` y
 * `startsWith`; `select` plano; el único (proveedorId, labVersion) de las listas, que lanza P2002
 * como Postgres; y `$transaction(fn)` que deshace todo si `fn` lanza.
 */
const B = vi.hoisted(() => {
  type Fila = Record<string, unknown>;
  const NOMBRES = [
    "product",
    "fotofficeProveedor",
    "fotofficeListaProveedor",
    "fotofficeListaProveedorItem",
    "fotofficeListaProveedorEmparejamiento",
    "fotofficeEquivalenciaProveedor",
    "fotofficeAvisoListaLab",
  ] as const;
  type Tabla = (typeof NOMBRES)[number];
  const datos = Object.fromEntries(NOMBRES.map((n) => [n, [] as Fila[]])) as Record<Tabla, Fila[]>;
  /** Todo `data` que recibió `product.update`: para comprobar que nunca se escribe `priceArs`. */
  const updatesProducto: Fila[] = [];
  let sec = 0;

  const cumpleValor = (v: unknown, cond: unknown): boolean => {
    if (cond && typeof cond === "object" && !(cond instanceof Date)) {
      const c = cond as Record<string, unknown>;
      if ("in" in c) return (c.in as unknown[]).includes(v);
      if ("not" in c) return c.not === null ? v !== null && v !== undefined : v !== c.not;
      if ("startsWith" in c) return typeof v === "string" && v.startsWith(c.startsWith as string);
      if ("gt" in c) return typeof v === "number" && v > (c.gt as number);
      if ("lt" in c) return typeof v === "number" && v < (c.lt as number);
      throw new Error(`filtro no soportado: ${JSON.stringify(c)}`);
    }
    return (v ?? null) === (cond ?? null) || (v instanceof Date && cond instanceof Date && v.getTime() === cond.getTime());
  };
  const cumple = (f: Fila, where: Fila = {}) => Object.entries(where).every(([k, c]) => cumpleValor(f[k], c));
  // La única relación que se lee anidada: el renglón de un emparejamiento (`item: { select }`).
  const relacion = (f: Fila, k: string, sel: unknown) => {
    if (k === "item" && sel && typeof sel === "object" && "select" in sel) {
      const it = datos.fotofficeListaProveedorItem.find((x) => x.id === f.itemId);
      return it ? elegir(it, (sel as { select: Record<string, boolean> }).select) : null;
    }
    return f[k] ?? null;
  };
  const elegir = (f: Fila, select?: Record<string, unknown>): Fila =>
    select ? Object.fromEntries(Object.entries(select).map(([k, sel]) => [k, relacion(f, k, sel)])) : { ...f };
  const ordenar = (filas: Fila[], orderBy?: Record<string, "asc" | "desc">) => {
    if (!orderBy) return filas;
    const [[k, dir]] = Object.entries(orderBy) as [[string, "asc" | "desc"]];
    const val = (x: unknown) => (x instanceof Date ? x.getTime() : (x as number | null) ?? -Infinity);
    return [...filas].sort((a, b) => (val(a[k]) - val(b[k])) * (dir === "asc" ? 1 : -1));
  };
  const DEFECTOS: Partial<Record<Tabla, () => Fila>> = {
    fotofficeListaProveedor: () => ({ estado: "BORRADOR", origen: "PRIVADA", labVersion: null, aplicadaAt: null, createdAt: new Date() }),
    fotofficeAvisoListaLab: () => ({ estado: "PENDIENTE", createdAt: new Date() }),
    fotofficeEquivalenciaProveedor: () => ({ factor: "1" }),
  };
  const insertar = (t: Tabla, data: Fila): Fila => {
    const fila: Fila = { id: `${t}-${++sec}`, ...(DEFECTOS[t]?.() ?? {}), ...data };
    if (t === "fotofficeListaProveedor" && fila.labVersion !== null) {
      if (datos[t].some((l) => l.proveedorId === fila.proveedorId && l.labVersion === fila.labVersion)) {
        throw Object.assign(new Error("Unique constraint failed on (proveedorId, labVersion)"), { code: "P2002" });
      }
    }
    datos[t].push(fila);
    return fila;
  };
  const delegado = (t: Tabla) => ({
    findFirst: async (a: { where?: Fila; select?: Record<string, unknown>; orderBy?: Record<string, "asc" | "desc"> } = {}) => {
      const f = ordenar(datos[t].filter((x) => cumple(x, a.where)), a.orderBy)[0];
      return f ? elegir(f, a.select) : null;
    },
    findMany: async (a: { where?: Fila; select?: Record<string, unknown>; orderBy?: Record<string, "asc" | "desc"> } = {}) =>
      ordenar(datos[t].filter((x) => cumple(x, a.where)), a.orderBy).map((f) => elegir(f, a.select)),
    create: async (a: { data: Fila; select?: Record<string, unknown> }) => elegir(insertar(t, a.data), a.select),
    createMany: async (a: { data: Fila[] }) => {
      for (const d of a.data) insertar(t, d);
      return { count: a.data.length };
    },
    createManyAndReturn: async (a: { data: Fila[]; select?: Record<string, unknown> }) => a.data.map((d) => elegir(insertar(t, d), a.select)),
    update: async (a: { where: { id: string }; data: Fila; select?: Record<string, unknown> }) => {
      const f = datos[t].find((x) => x.id === a.where.id);
      if (!f) throw Object.assign(new Error("Record not found"), { code: "P2025" });
      if (t === "product") updatesProducto.push({ ...a.data });
      Object.assign(f, a.data);
      return elegir(f, a.select);
    },
    updateMany: async (a: { where: Fila; data: Fila }) => {
      const filas = datos[t].filter((x) => cumple(x, a.where));
      for (const f of filas) Object.assign(f, a.data);
      return { count: filas.length };
    },
    upsert: async (a: { where: Record<string, Fila>; create: Fila; update: Fila }) => {
      const where = Object.values(a.where)[0]!;
      const f = datos[t].find((x) => cumple(x, where));
      if (f) {
        Object.assign(f, a.update);
        return { ...f };
      }
      return { ...insertar(t, a.create) };
    },
  });
  const tablas = Object.fromEntries(NOMBRES.map((n) => [n, delegado(n)])) as Record<Tabla, ReturnType<typeof delegado>>;
  const prisma = {
    ...tablas,
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const copia = Object.fromEntries(NOMBRES.map((n) => [n, datos[n].map((f) => ({ ...f }))]));
      const largoUpdates = updatesProducto.length;
      try {
        return await fn(tablas);
      } catch (e) {
        for (const n of NOMBRES) datos[n] = copia[n] as Fila[];
        updatesProducto.length = largoUpdates;
        throw e;
      }
    },
  };
  return {
    prisma,
    tablas,
    datos,
    updatesProducto,
    vaciar() {
      for (const n of NOMBRES) datos[n] = [];
      updatesProducto.length = 0;
      sec = 0;
    },
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));

const R = await import("./recibir");
const A = await import("./avisos");

// ── Datos de prueba ──────────────────────────────────────────────────────────────────────

function renglon(codigo: string, costoMinor: number, extra: Partial<RenglonCompartido> = {}): RenglonCompartido {
  const producto = extra.producto ?? `Copia ${codigo}`;
  return {
    fila: 1,
    tipo: "PRODUCTO",
    categoria: "Copias",
    producto,
    modelo: null,
    medida: null,
    variante: null,
    cantidadMinima: null,
    unidad: "unidad",
    costoMinor,
    codigoProveedor: null,
    notas: null,
    clave: `producto|copias|${producto.toLowerCase()}||||`,
    codigo,
    ...extra,
  };
}

const lista = (version: number, renglones: RenglonCompartido[]): ListaLab => ({ labId: 7, version, vigencia: "2026-12", renglones });

function proveedor(id: string, workspaceId: string, extra: Record<string, unknown> = {}) {
  B.datos.fotofficeProveedor.push({ id, workspaceId, name: `Lab ${id}`, labId: 7, active: true, ...extra });
}

function producto(id: string, workspaceId: string, extra: Record<string, unknown> = {}) {
  B.datos.product.push({
    id,
    workspaceId,
    name: `Producto ${id}`,
    isActive: true,
    costArs: "1000.00",
    priceArs: "3000.00",
    marginPct: "200.00",
    preferredProveedorId: "prov1",
    costUpdatedAt: null,
    ...extra,
  });
}

function equivalencia(workspaceId: string, proveedorId: string, clave: string, productId: string, factor = "1") {
  B.datos.fotofficeEquivalenciaProveedor.push({ id: `eq-${productId}`, workspaceId, proveedorId, clave, productId, factor });
}

const prod = (id: string) => B.datos.product.find((p) => p.id === id)!;
const avisos = () => B.datos.fotofficeAvisoListaLab;
type Resumen = {
  proveedorNombre: string;
  version: number;
  cambios: { productId: string; nombre: string; costoAntesMinor: number; costoNuevoMinor: number }[];
  promedioPct: number;
  sube: boolean;
  nuevos: number;
  desaparecidos: { productId: string; nombre: string }[];
  privadaManda: boolean;
};
const resumen = (i = 0) => avisos()[i]!.resumen as Resumen;

beforeEach(() => {
  B.vaciar();
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

// ── recibirListaEnEstudio ────────────────────────────────────────────────────────────────

describe("recibirListaEnEstudio", () => {
  it("aplica costo y no toca precio", async () => {
    proveedor("prov1", "w1");
    producto("p1", "w1");
    equivalencia("w1", "prov1", "lab:A1", "p1");

    const r = await R.recibirListaEnEstudio("w1", "prov1", lista(1, [renglon("A1", 110_000)]));

    expect(r).toMatchObject({ ok: true });
    expect(prod("p1").costArs).toBe("1100.00");
    expect(prod("p1").costUpdatedAt).toBeInstanceOf(Date);
    expect(prod("p1").priceArs).toBe("3000.00");
    for (const d of B.updatesProducto) expect(d).not.toHaveProperty("priceArs");

    const l = B.datos.fotofficeListaProveedor[0]!;
    expect(l).toMatchObject({ workspaceId: "w1", proveedorId: "prov1", origen: "COMPARTIDA", labVersion: 1, estado: "APLICADA", creadaPorUserId: null, vigencia: "2026-12" });
    expect(l.aplicadaAt).toBeInstanceOf(Date);
    expect(B.datos.fotofficeListaProveedorItem[0]).toMatchObject({ codigoCompartido: "A1", costoArs: "1100.00", clave: "producto|copias|copia a1||||" });
    expect(B.datos.fotofficeListaProveedorEmparejamiento[0]).toMatchObject({ productId: "p1", factor: "1" });
    expect(resumen()).toMatchObject({
      proveedorNombre: "Lab prov1",
      version: 1,
      cambios: [{ productId: "p1", nombre: "Producto p1", costoAntesMinor: 100_000, costoNuevoMinor: 110_000 }],
      promedioPct: 10,
      sube: true,
      nuevos: 0,
      desaparecidos: [],
      privadaManda: false,
    });
    expect(r).toMatchObject({ listaId: l.id, avisoId: avisos()[0]!.id });
  });

  it("guarda marginPct con la ganancia real nueva", async () => {
    proveedor("prov1", "w1");
    producto("p1", "w1");
    producto("p2", "w1", { marginPct: null }); // precio a mano: sigue sin margen
    equivalencia("w1", "prov1", "lab:A1", "p1");
    equivalencia("w1", "prov1", "lab:A2", "p2");

    await R.recibirListaEnEstudio("w1", "prov1", lista(1, [renglon("A1", 120_000), renglon("A2", 120_000)]));

    // 3000 / 1200 − 1 = 150 %
    expect(prod("p1").marginPct).toBe("150.00");
    expect(prod("p2").marginPct).toBeNull();
    expect(prod("p2").costArs).toBe("1200.00");
    for (const d of B.updatesProducto) expect(d).not.toHaveProperty("priceArs");
  });

  it("aplica el factor del emparejamiento y sólo a los productos cuyo preferido es este proveedor", async () => {
    proveedor("prov1", "w1");
    producto("p1", "w1");
    producto("p2", "w1", { preferredProveedorId: "otro" });
    equivalencia("w1", "prov1", "lab:A1", "p1", "2.5000");
    equivalencia("w1", "prov1", "lab:A2", "p2");

    await R.recibirListaEnEstudio("w1", "prov1", lista(1, [renglon("A1", 50_000), renglon("A2", 200_000)]));

    expect(prod("p1").costArs).toBe("1250.00");
    expect(prod("p2").costArs).toBe("1000.00");
    expect(resumen().cambios.map((c) => c.productId)).toEqual(["p1"]);
  });

  it("primera llegada: empareja por la clave privada y guarda la equivalencia por código", async () => {
    proveedor("prov1", "w1");
    producto("p1", "w1");
    const r = renglon("A1", 110_000);
    equivalencia("w1", "prov1", r.clave, "p1", "1.0000");

    await R.recibirListaEnEstudio("w1", "prov1", lista(1, [r]));

    expect(prod("p1").costArs).toBe("1100.00");
    const eqs = B.datos.fotofficeEquivalenciaProveedor.filter((e) => e.productId === "p1");
    expect(eqs).toHaveLength(1);
    expect(eqs[0]).toMatchObject({ clave: "lab:A1", factor: "1.0000" });
  });

  it("misma versión dos veces → repetida, sin segundo aviso", async () => {
    proveedor("prov1", "w1");
    producto("p1", "w1");
    equivalencia("w1", "prov1", "lab:A1", "p1");
    const l = lista(1, [renglon("A1", 110_000)]);

    await R.recibirListaEnEstudio("w1", "prov1", l);
    const r2 = await R.recibirListaEnEstudio("w1", "prov1", l);

    expect(r2).toEqual({ ok: true, repetida: true });
    expect(B.datos.fotofficeListaProveedor).toHaveLength(1);
    expect(avisos()).toHaveLength(1);
  });

  it("carrera entre aviso y cron: el P2002 del único se toma como repetida y no deja nada a medias", async () => {
    proveedor("prov1", "w1");
    producto("p1", "w1");
    equivalencia("w1", "prov1", "lab:A1", "p1");
    // Otro proceso ya guardó la versión 1, pero la consulta previa no la vio (todavía no estaba confirmada).
    B.datos.fotofficeListaProveedor.push({ id: "ajena", workspaceId: "w1", proveedorId: "prov1", origen: "COMPARTIDA", labVersion: 1, estado: "APLICADA", aplicadaAt: new Date() });
    const original = B.tablas.fotofficeListaProveedor.findFirst;
    let ocultar = true;
    vi.spyOn(B.tablas.fotofficeListaProveedor, "findFirst").mockImplementation(async (a) => {
      if (ocultar && a?.where && "labVersion" in a.where) {
        ocultar = false;
        return null;
      }
      return original(a);
    });

    const r = await R.recibirListaEnEstudio("w1", "prov1", lista(1, [renglon("A1", 110_000)]));

    expect(r).toEqual({ ok: true, repetida: true });
    expect(B.datos.fotofficeListaProveedor).toHaveLength(1);
    expect(avisos()).toHaveLength(0);
    expect(prod("p1").costArs).toBe("1000.00");
  });

  it("una versión más vieja que la ya recibida no pisa nada", async () => {
    proveedor("prov1", "w1");
    producto("p1", "w1");
    equivalencia("w1", "prov1", "lab:A1", "p1");
    await R.recibirListaEnEstudio("w1", "prov1", lista(2, [renglon("A1", 110_000)]));

    const r = await R.recibirListaEnEstudio("w1", "prov1", lista(1, [renglon("A1", 90_000)]));

    expect(r).toEqual({ ok: true, repetida: true });
    expect(prod("p1").costArs).toBe("1100.00");
  });

  it("privada más nueva → no cambia costos y aviso con privadaManda", async () => {
    proveedor("prov1", "w1");
    producto("p1", "w1");
    equivalencia("w1", "prov1", "lab:A1", "p1");
    B.datos.fotofficeListaProveedor.push(
      { id: "c1", workspaceId: "w1", proveedorId: "prov1", origen: "COMPARTIDA", labVersion: 1, estado: "APLICADA", aplicadaAt: new Date("2026-11-01") },
      { id: "pr1", workspaceId: "w1", proveedorId: "prov1", origen: "PRIVADA", labVersion: null, estado: "APLICADA", aplicadaAt: new Date("2026-11-20") },
    );

    const r = await R.recibirListaEnEstudio("w1", "prov1", lista(2, [renglon("A1", 150_000)]));

    expect(r).toMatchObject({ ok: true });
    expect(prod("p1").costArs).toBe("1000.00");
    expect(B.updatesProducto).toHaveLength(0);
    expect(resumen()).toMatchObject({ privadaManda: true, cambios: [], version: 2 });
    // La lista se guarda igual y la equivalencia queda por código.
    expect(B.datos.fotofficeListaProveedor.filter((l) => l.labVersion === 2)).toHaveLength(1);
    expect(B.datos.fotofficeEquivalenciaProveedor.find((e) => e.productId === "p1")).toMatchObject({ clave: "lab:A1" });
  });

  it("privada más nueva: la compartida queda sin aplicar y la siguiente versión tampoco pisa", async () => {
    proveedor("prov1", "w1");
    producto("p1", "w1");
    equivalencia("w1", "prov1", "lab:A1", "p1");
    B.datos.fotofficeListaProveedor.push(
      { id: "c1", workspaceId: "w1", proveedorId: "prov1", origen: "COMPARTIDA", labVersion: 1, estado: "APLICADA", aplicadaAt: new Date("2026-11-01") },
      { id: "pr1", workspaceId: "w1", proveedorId: "prov1", origen: "PRIVADA", labVersion: null, estado: "APLICADA", aplicadaAt: new Date("2026-11-20") },
    );

    await R.recibirListaEnEstudio("w1", "prov1", lista(2, [renglon("A1", 150_000)]));
    await R.recibirListaEnEstudio("w1", "prov1", lista(3, [renglon("A1", 160_000)]));

    const v = (n: number) => B.datos.fotofficeListaProveedor.find((l) => l.labVersion === n)!;
    expect(v(2).aplicadaAt).toBeNull();
    expect(v(3).aplicadaAt).toBeNull();
    expect(prod("p1").costArs).toBe("1000.00");
    expect(B.updatesProducto).toHaveLength(0);
    expect(avisos().map((a) => (a.resumen as Resumen).privadaManda)).toEqual([true, true]);
  });

  it("después de «Usar la lista compartida», la siguiente versión aplica sus costos", async () => {
    proveedor("prov1", "w1");
    producto("p1", "w1");
    equivalencia("w1", "prov1", "lab:A1", "p1");
    B.datos.fotofficeListaProveedor.push(
      { id: "c1", workspaceId: "w1", proveedorId: "prov1", origen: "COMPARTIDA", labVersion: 1, estado: "APLICADA", aplicadaAt: new Date("2026-11-01") },
      { id: "pr1", workspaceId: "w1", proveedorId: "prov1", origen: "PRIVADA", labVersion: null, estado: "APLICADA", aplicadaAt: new Date("2026-11-20") },
    );
    const r2 = await R.recibirListaEnEstudio("w1", "prov1", lista(2, [renglon("A1", 150_000)]));
    const avisoId = "avisoId" in r2 ? r2.avisoId! : "";

    expect(await A.usarListaCompartida("w1", avisoId)).toEqual({ ok: true, cambios: 1 });
    expect(prod("p1").costArs).toBe("1500.00");
    expect(B.datos.fotofficeListaProveedor.find((l) => l.labVersion === 2)!.aplicadaAt).toBeInstanceOf(Date);

    await R.recibirListaEnEstudio("w1", "prov1", lista(3, [renglon("A1", 160_000)]));
    expect(prod("p1").costArs).toBe("1600.00");
    expect(prod("p1").priceArs).toBe("3000.00");
    expect(B.datos.fotofficeListaProveedor.find((l) => l.labVersion === 3)!.aplicadaAt).toBeInstanceOf(Date);
    for (const d of B.updatesProducto) expect(d).not.toHaveProperty("priceArs");
  });

  it("primera llegada con privada vieja → aplica costos, privadaManda false", async () => {
    proveedor("prov1", "w1");
    producto("p1", "w1");
    equivalencia("w1", "prov1", "lab:A1", "p1");
    B.datos.fotofficeListaProveedor.push({ id: "pr1", workspaceId: "w1", proveedorId: "prov1", origen: "PRIVADA", labVersion: null, estado: "APLICADA", aplicadaAt: new Date("2026-11-20") });

    await R.recibirListaEnEstudio("w1", "prov1", lista(1, [renglon("A1", 150_000)]));

    expect(prod("p1").costArs).toBe("1500.00");
    expect(prod("p1").priceArs).toBe("3000.00");
    expect(resumen()).toMatchObject({ privadaManda: false, cambios: [{ productId: "p1", costoAntesMinor: 100_000, costoNuevoMinor: 150_000 }] });
  });

  it("una privada más vieja que la última compartida no manda", async () => {
    proveedor("prov1", "w1");
    producto("p1", "w1");
    equivalencia("w1", "prov1", "lab:A1", "p1");
    B.datos.fotofficeListaProveedor.push(
      { id: "pr1", workspaceId: "w1", proveedorId: "prov1", origen: "PRIVADA", labVersion: null, estado: "APLICADA", aplicadaAt: new Date("2026-10-01") },
      { id: "c1", workspaceId: "w1", proveedorId: "prov1", origen: "COMPARTIDA", labVersion: 1, estado: "APLICADA", aplicadaAt: new Date("2026-11-01") },
    );

    await R.recibirListaEnEstudio("w1", "prov1", lista(2, [renglon("A1", 150_000)]));

    expect(prod("p1").costArs).toBe("1500.00");
    expect(resumen().privadaManda).toBe(false);
  });

  it("primera llegada: los renglones sin emparejar no cuentan como nuevos ni crean aviso", async () => {
    proveedor("prov1", "w1");
    producto("p1", "w1");
    equivalencia("w1", "prov1", "lab:A1", "p1");

    const r = await R.recibirListaEnEstudio("w1", "prov1", lista(1, [renglon("A1", 100_000), renglon("B9", 50_000), renglon("C3", 70_000)]));

    expect(r).toMatchObject({ ok: true, avisoId: null });
    expect(avisos()).toHaveLength(0);
  });

  it("primera llegada con cambio de costo: aviso, pero sin contar nuevos", async () => {
    proveedor("prov1", "w1");
    producto("p1", "w1");
    equivalencia("w1", "prov1", "lab:A1", "p1");

    await R.recibirListaEnEstudio("w1", "prov1", lista(1, [renglon("A1", 110_000), renglon("B9", 50_000)]));

    expect(resumen()).toMatchObject({ nuevos: 0, cambios: [{ productId: "p1" }] });
  });

  it("nuevos: sólo los códigos que no venían en la versión compartida anterior, y no se repiten", async () => {
    proveedor("prov1", "w1");
    producto("p1", "w1");
    equivalencia("w1", "prov1", "lab:A1", "p1");
    await R.recibirListaEnEstudio("w1", "prov1", lista(1, [renglon("A1", 100_000), renglon("B9", 50_000)]));

    await R.recibirListaEnEstudio("w1", "prov1", lista(2, [renglon("A1", 100_000), renglon("B9", 50_000), renglon("C3", 70_000)]));
    expect(avisos()).toHaveLength(1);
    expect(resumen(0)).toMatchObject({ version: 2, nuevos: 1, cambios: [], desaparecidos: [] });

    // La versión 3 trae lo mismo: B9 y C3 ya no son nuevos.
    const r3 = await R.recibirListaEnEstudio("w1", "prov1", lista(3, [renglon("A1", 100_000), renglon("B9", 50_000), renglon("C3", 70_000)]));
    expect(r3).toMatchObject({ ok: true, avisoId: null });
    expect(avisos()).toHaveLength(1);
  });

  it("desaparecidos: sólo productos de códigos que venían en la anterior, una sola vez", async () => {
    proveedor("prov1", "w1");
    producto("p1", "w1");
    producto("p2", "w1");
    producto("p3", "w1");
    equivalencia("w1", "prov1", "lab:A1", "p1");
    equivalencia("w1", "prov1", "lab:A2", "p2");
    // Recordado por un código que el laboratorio nunca mandó en la anterior: no se avisa.
    equivalencia("w1", "prov1", "lab:Z9", "p3");
    await R.recibirListaEnEstudio("w1", "prov1", lista(1, [renglon("A1", 100_000), renglon("A2", 100_000)]));
    expect(avisos()).toHaveLength(0);

    await R.recibirListaEnEstudio("w1", "prov1", lista(2, [renglon("A1", 100_000)]));
    expect(resumen(0)).toMatchObject({ desaparecidos: [{ productId: "p2", nombre: "Producto p2" }], cambios: [], nuevos: 0 });
    // Conserva su último costo.
    expect(prod("p2").costArs).toBe("1000.00");

    // En la versión 3 A2 sigue sin venir, pero ya no venía en la 2: no se vuelve a avisar.
    const r3 = await R.recibirListaEnEstudio("w1", "prov1", lista(3, [renglon("A1", 100_000)]));
    expect(r3).toMatchObject({ ok: true, avisoId: null });
    expect(avisos()).toHaveLength(1);
  });

  it("sin cambios ni nuevos → sin aviso", async () => {
    proveedor("prov1", "w1");
    producto("p1", "w1");
    equivalencia("w1", "prov1", "lab:A1", "p1");

    const r = await R.recibirListaEnEstudio("w1", "prov1", lista(1, [renglon("A1", 100_000)]));

    expect(r).toMatchObject({ ok: true, avisoId: null });
    expect(avisos()).toHaveLength(0);
    expect(B.datos.fotofficeListaProveedor).toHaveLength(1);
    expect(B.updatesProducto).toHaveLength(0);
  });

  it("un renglón con costo cero o negativo no toca el costo", async () => {
    proveedor("prov1", "w1");
    producto("p1", "w1");
    producto("p2", "w1");
    equivalencia("w1", "prov1", "lab:A1", "p1");
    equivalencia("w1", "prov1", "lab:A2", "p2");

    await R.recibirListaEnEstudio("w1", "prov1", lista(1, [renglon("A1", 0), renglon("A2", -500)]));

    expect(prod("p1").costArs).toBe("1000.00");
    expect(prod("p2").costArs).toBe("1000.00");
    expect(B.updatesProducto).toHaveLength(0);
    expect(avisos()).toHaveLength(0);
  });
});

describe("aplicarCostoSinTocarPrecio", () => {
  it("con el mismo costo no escribe nada", async () => {
    producto("p1", "w1");
    const r = await B.prisma.$transaction((tx) => R.aplicarCostoSinTocarPrecio(tx as never, "p1", 100_000));
    expect(r).toEqual({ costoAntesMinor: 100_000, cambio: false });
    expect(B.updatesProducto).toHaveLength(0);
  });
  it("sin costo anterior: lo carga y devuelve null como costo previo", async () => {
    producto("p1", "w1", { costArs: null, marginPct: null });
    const r = await B.prisma.$transaction((tx) => R.aplicarCostoSinTocarPrecio(tx as never, "p1", 80_000));
    expect(r).toEqual({ costoAntesMinor: null, cambio: true });
    expect(prod("p1")).toMatchObject({ costArs: "800.00", priceArs: "3000.00", marginPct: null });
  });
});

// ── procesarNovedadLab y ponerseAlDia ────────────────────────────────────────────────────

describe("procesarNovedadLab", () => {
  it("dos estudios con el mismo lab → dos listas y dos avisos", async () => {
    proveedor("prov1", "w1");
    proveedor("prov2", "w2");
    proveedor("prov3", "w3", { active: false });
    producto("p1", "w1");
    producto("q1", "w2", { preferredProveedorId: "prov2" });
    equivalencia("w1", "prov1", "lab:A1", "p1");
    equivalencia("w2", "prov2", "lab:A1", "q1");
    const leer = vi.fn(async () => lista(1, [renglon("A1", 110_000)]));

    const r = await R.procesarNovedadLab(7, { leer });

    expect(leer).toHaveBeenCalledTimes(1);
    expect(r).toEqual({ estudios: 2, repetidas: 0, errores: 0 });
    expect(B.datos.fotofficeListaProveedor.map((l) => l.workspaceId).sort()).toEqual(["w1", "w2"]);
    expect(avisos().map((a) => a.workspaceId).sort()).toEqual(["w1", "w2"]);
    expect(prod("p1").costArs).toBe("1100.00");
    expect(prod("q1").costArs).toBe("1100.00");

    expect(await R.procesarNovedadLab(7, { leer })).toEqual({ estudios: 0, repetidas: 2, errores: 0 });
  });

  it("si falla un estudio, sigue con los demás", async () => {
    proveedor("prov1", "w1");
    proveedor("prov2", "w2");
    producto("p1", "w1");
    producto("q1", "w2", { preferredProveedorId: "prov2" });
    equivalencia("w1", "prov1", "lab:A1", "p1");
    equivalencia("w2", "prov2", "lab:A1", "q1");
    const original = B.tablas.product.update;
    vi.spyOn(B.tablas.product, "update").mockImplementation(async (a) => {
      if (a.where.id === "p1") throw new Error("se cayó la base");
      return original(a);
    });

    const r = await R.procesarNovedadLab(7, { leer: async () => lista(1, [renglon("A1", 110_000)]) });

    expect(r).toEqual({ estudios: 1, repetidas: 0, errores: 1 });
    expect(B.datos.fotofficeListaProveedor.map((l) => l.workspaceId)).toEqual(["w2"]);
    expect(prod("p1").costArs).toBe("1000.00");
    expect(prod("q1").costArs).toBe("1100.00");
  });

  it("sin lista publicada no hace nada; con error de CLF no toca nada", async () => {
    proveedor("prov1", "w1");
    expect(await R.procesarNovedadLab(7, { leer: async () => null })).toEqual({ estudios: 0, repetidas: 0, errores: 0 });
    expect(await R.procesarNovedadLab(7, { leer: async () => ({ error: "CLF no respondió a tiempo" }) })).toEqual({ estudios: 0, repetidas: 0, errores: 1 });
    expect(B.datos.fotofficeListaProveedor).toHaveLength(0);
  });
});

describe("ponerseAlDia", () => {
  const dir = (id: number, version: number | null) => ({
    id,
    nombre: `Lab ${id}`,
    ciudad: null,
    provincia: null,
    email: "lab@x.com",
    telefono: null,
    logoUrl: null,
    duenio: "LAB" as const,
    version,
  });

  it("procesa sólo los laboratorios con algún proveedor atrasado", async () => {
    proveedor("prov1", "w1", { labId: 7 });
    proveedor("prov2", "w2", { labId: 7 });
    proveedor("prov3", "w1", { labId: 8 });
    proveedor("prov4", "w1", { labId: 9 });
    proveedor("prov5", "w3", { labId: 10, active: false });
    B.datos.fotofficeListaProveedor.push(
      { id: "a", workspaceId: "w1", proveedorId: "prov1", origen: "COMPARTIDA", labVersion: 3, estado: "APLICADA" },
      { id: "b", workspaceId: "w2", proveedorId: "prov2", origen: "COMPARTIDA", labVersion: 2, estado: "APLICADA" },
      { id: "c", workspaceId: "w1", proveedorId: "prov3", origen: "COMPARTIDA", labVersion: 5, estado: "APLICADA" },
    );
    const listar = vi.fn(async () => [dir(7, 3), dir(8, 5), dir(9, null), dir(10, 4)]);
    const leer = vi.fn(async (labId: number) => ({ labId, version: 3, vigencia: "2026-12", renglones: [] }));

    const r = await R.ponerseAlDia({ listar, leer });

    expect(listar).toHaveBeenCalledTimes(1);
    expect(leer.mock.calls.map((c) => c[0])).toEqual([7]);
    expect(r).toEqual({ labs: 1 });
  });

  it("si el directorio falla, no hace nada", async () => {
    proveedor("prov1", "w1");
    const leer = vi.fn();
    expect(await R.ponerseAlDia({ listar: async () => ({ error: "x" }), leer })).toEqual({ labs: 0 });
    expect(leer).not.toHaveBeenCalled();
  });
});
