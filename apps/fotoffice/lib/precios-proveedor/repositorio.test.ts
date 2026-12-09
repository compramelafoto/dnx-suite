import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Base falsa, sólo con lo que usan `emparejarProducto` y `soltarProducto`: filtros por igualdad,
 * `gt`/`not: null` y la relación `lista` del renglón (en `where` y en `select`); `orderBy` por un
 * campo; `upsert` por su único; `deleteMany`; y `$transaction(fn)` que deshace todo si `fn` lanza.
 */
const B = vi.hoisted(() => {
  type Fila = Record<string, unknown>;
  const NOMBRES = [
    "product",
    "fotofficeListaProveedor",
    "fotofficeListaProveedorItem",
    "fotofficeListaProveedorEmparejamiento",
    "fotofficeEquivalenciaProveedor",
  ] as const;
  type Tabla = (typeof NOMBRES)[number];
  const datos = Object.fromEntries(NOMBRES.map((n) => [n, [] as Fila[]])) as Record<Tabla, Fila[]>;
  const updatesProducto: Fila[] = [];
  let sec = 0;

  const listaDe = (f: Fila) => datos.fotofficeListaProveedor.find((l) => l.id === f.listaId);
  const cumpleValor = (v: unknown, cond: unknown): boolean => {
    if (cond && typeof cond === "object") {
      const c = cond as Record<string, unknown>;
      if ("gt" in c) return typeof v === "number" && v > (c.gt as number);
      if ("not" in c) return c.not === null ? v !== null && v !== undefined : v !== c.not;
      throw new Error(`filtro no soportado: ${JSON.stringify(c)}`);
    }
    return (v ?? null) === (cond ?? null);
  };
  const cumple = (f: Fila, where: Fila = {}): boolean =>
    Object.entries(where).every(([k, c]) => {
      if (k === "lista") {
        const l = listaDe(f);
        return !!l && cumple(l, c as Fila);
      }
      return cumpleValor(f[k], c);
    });
  const elegir = (f: Fila, select?: Record<string, unknown>): Fila =>
    select
      ? Object.fromEntries(
          Object.entries(select).map(([k, sel]) => {
            if (k === "lista" && sel && typeof sel === "object") {
              const l = listaDe(f);
              return [k, l ? elegir(l, (sel as { select: Record<string, unknown> }).select) : null];
            }
            return [k, f[k] ?? null];
          }),
        )
      : { ...f };
  const ordenar = (filas: Fila[], orderBy?: Record<string, "asc" | "desc">) => {
    if (!orderBy) return filas;
    const [[k, dir]] = Object.entries(orderBy) as [[string, "asc" | "desc"]];
    const val = (x: unknown) => (x as number | null) ?? -Infinity;
    return [...filas].sort((a, b) => (val(a[k]) - val(b[k])) * (dir === "asc" ? 1 : -1));
  };
  const delegado = (t: Tabla) => ({
    findFirst: async (a: { where?: Fila; select?: Record<string, unknown>; orderBy?: Record<string, "asc" | "desc"> } = {}) => {
      const f = ordenar(datos[t].filter((x) => cumple(x, a.where)), a.orderBy)[0];
      return f ? elegir(f, a.select) : null;
    },
    update: async (a: { where: { id: string }; data: Fila }) => {
      const f = datos[t].find((x) => x.id === a.where.id);
      if (!f) throw Object.assign(new Error("Record not found"), { code: "P2025" });
      if (t === "product") updatesProducto.push({ ...a.data });
      Object.assign(f, a.data);
      return { ...f };
    },
    upsert: async (a: { where: Record<string, Fila>; create: Fila; update: Fila }) => {
      const where = Object.values(a.where)[0]!;
      const f = datos[t].find((x) => cumple(x, where));
      if (f) {
        Object.assign(f, a.update);
        return { ...f };
      }
      const nueva = { id: `${t}-${++sec}`, ...a.create };
      datos[t].push(nueva);
      return { ...nueva };
    },
    deleteMany: async (a: { where: Fila }) => {
      const antes = datos[t].length;
      datos[t] = datos[t].filter((x) => !cumple(x, a.where));
      return { count: antes - datos[t].length };
    },
  });
  const tablas = Object.fromEntries(NOMBRES.map((n) => [n, delegado(n)])) as Record<Tabla, ReturnType<typeof delegado>>;
  const prisma = {
    ...tablas,
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const copia = Object.fromEntries(NOMBRES.map((n) => [n, datos[n].map((f) => ({ ...f }))]));
      try {
        return await fn(tablas);
      } catch (e) {
        for (const n of NOMBRES) datos[n] = copia[n] as Fila[];
        throw e;
      }
    },
  };
  return {
    prisma,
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
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: {} }));

const R = await import("./repositorio");

// ── Datos de prueba ──────────────────────────────────────────────────────────────────────

/** Una lista COMPARTIDA del proveedor prov1 con un renglón (código A1, costo 1200). */
function compartida(version: number, extra: Record<string, unknown> = {}) {
  const listaId = `c${version}`;
  B.datos.fotofficeListaProveedor.push({
    id: listaId,
    workspaceId: "w1",
    proveedorId: "prov1",
    origen: "COMPARTIDA",
    estado: "APLICADA",
    labVersion: version,
    aplicadaAt: new Date("2026-12-01"),
    ...extra,
  });
  B.datos.fotofficeListaProveedorItem.push({ id: `it${version}`, listaId, costoArs: "1200.00", codigoCompartido: "A1" });
  return `it${version}`;
}

function producto(extra: Record<string, unknown> = {}) {
  B.datos.product.push({
    id: "p1",
    workspaceId: "w1",
    costArs: "1000.00",
    priceArs: "3000.00",
    marginPct: "200.00",
    preferredProveedorId: "prov1",
    ...extra,
  });
}

const prod = () => B.datos.product[0]!;
const REEMPLAZADA = "Esta lista ya fue reemplazada por una versión más nueva.";

beforeEach(() => B.vaciar());

// ── emparejarProducto / soltarProducto en una lista compartida ───────────────────────────

describe("emparejarProducto en una lista compartida", () => {
  it("en la versión vigente aplica el costo sin tocar el precio y recuerda lab:<codigo>", async () => {
    compartida(1);
    const item = compartida(2);
    producto();

    const r = await R.emparejarProducto("w1", item, "p1", 1);

    expect(r).toEqual({ ok: true });
    expect(prod().costArs).toBe("1200.00");
    expect(prod().priceArs).toBe("3000.00");
    for (const d of B.updatesProducto) expect(d).not.toHaveProperty("priceArs");
    expect(B.datos.fotofficeListaProveedorEmparejamiento).toEqual([
      expect.objectContaining({ listaId: "c2", itemId: item, productId: "p1", factor: "1.0000" }),
    ]);
    expect(B.datos.fotofficeEquivalenciaProveedor).toEqual([
      expect.objectContaining({ workspaceId: "w1", proveedorId: "prov1", productId: "p1", clave: "lab:A1", factor: "1.0000" }),
    ]);
  });

  it("en una versión reemplazada por otra más nueva da error y no toca nada", async () => {
    const vieja = compartida(1);
    compartida(2);
    producto();

    const r = await R.emparejarProducto("w1", vieja, "p1", 1);

    expect(r).toEqual({ ok: false, error: REEMPLAZADA });
    expect(prod().costArs).toBe("1000.00");
    expect(B.datos.fotofficeListaProveedorEmparejamiento).toHaveLength(0);
    expect(B.datos.fotofficeEquivalenciaProveedor).toHaveLength(0);
  });

  it("una versión más nueva de OTRO proveedor no la reemplaza", async () => {
    const item = compartida(1);
    B.datos.fotofficeListaProveedor.push({ id: "otra", workspaceId: "w1", proveedorId: "prov2", origen: "COMPARTIDA", estado: "APLICADA", labVersion: 5 });
    producto();

    expect(await R.emparejarProducto("w1", item, "p1", 1)).toEqual({ ok: true });
  });

  it("si una lista privada más nueva manda (sin aplicadaAt), empareja y recuerda pero no aplica el costo", async () => {
    const item = compartida(1, { aplicadaAt: null });
    producto();

    expect(await R.emparejarProducto("w1", item, "p1", 1)).toEqual({ ok: true });

    expect(prod().costArs).toBe("1000.00");
    expect(B.updatesProducto).toHaveLength(0);
    expect(B.datos.fotofficeListaProveedorEmparejamiento).toHaveLength(1);
    expect(B.datos.fotofficeEquivalenciaProveedor[0]).toMatchObject({ clave: "lab:A1" });
  });
});

describe("soltarProducto en una lista compartida", () => {
  it("en la versión vigente borra el emparejamiento y olvida lab:<codigo>", async () => {
    const item = compartida(1);
    producto();
    await R.emparejarProducto("w1", item, "p1", 1);

    const r = await R.soltarProducto("w1", item, "p1");

    expect(r).toEqual({ ok: true });
    expect(B.datos.fotofficeListaProveedorEmparejamiento).toHaveLength(0);
    expect(B.datos.fotofficeEquivalenciaProveedor).toHaveLength(0);
  });

  it("en una versión reemplazada da error y no olvida nada", async () => {
    const vieja = compartida(1);
    compartida(2);
    producto();
    B.datos.fotofficeListaProveedorEmparejamiento.push({ id: "e1", listaId: "c1", itemId: vieja, productId: "p1", factor: "1.0000" });
    B.datos.fotofficeEquivalenciaProveedor.push({ id: "q1", workspaceId: "w1", proveedorId: "prov1", productId: "p1", clave: "lab:A1", factor: "1.0000" });

    const r = await R.soltarProducto("w1", vieja, "p1");

    expect(r).toEqual({ ok: false, error: REEMPLAZADA });
    expect(B.datos.fotofficeListaProveedorEmparejamiento).toHaveLength(1);
    expect(B.datos.fotofficeEquivalenciaProveedor).toHaveLength(1);
  });
});
