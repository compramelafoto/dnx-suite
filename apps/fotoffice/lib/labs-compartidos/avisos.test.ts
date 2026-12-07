import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Base falsa mínima para `avisos.ts`: filtros por igualdad, `in`; `select` plano; `updateMany` con
 * `count` (la condición de estado que evita aplicar dos veces) y `$transaction(fn)` que deshace todo
 * si `fn` lanza.
 */
const B = vi.hoisted(() => {
  type Fila = Record<string, unknown>;
  const NOMBRES = [
    "product",
    "fotofficeAvisoListaLab",
    "fotofficeReglaPrecios",
    "fotofficeListaProveedor",
    "fotofficeListaProveedorEmparejamiento",
  ] as const;
  type Tabla = (typeof NOMBRES)[number];
  const datos = Object.fromEntries(
    NOMBRES.map((n) => [n, [] as Fila[]]),
  ) as Record<Tabla, Fila[]>;
  const updatesProducto: { id: unknown; data: Fila }[] = [];

  const cumpleValor = (v: unknown, cond: unknown): boolean => {
    if (cond && typeof cond === "object" && !(cond instanceof Date)) {
      const c = cond as Record<string, unknown>;
      if ("in" in c) return (c.in as unknown[]).includes(v);
      if ("gt" in c) return typeof v === "number" && v > (c.gt as number);
      throw new Error(`filtro no soportado: ${JSON.stringify(c)}`);
    }
    return (v ?? null) === (cond ?? null);
  };
  const cumple = (f: Fila, where: Fila = {}) =>
    Object.entries(where).every(([k, c]) => cumpleValor(f[k], c));
  const elegir = (f: Fila, select?: Record<string, boolean>) =>
    select
      ? Object.fromEntries(Object.keys(select).map((k) => [k, f[k] ?? null]))
      : { ...f };
  const delegado = (t: Tabla) => ({
    findFirst: async (
      a: { where?: Fila; select?: Record<string, boolean> } = {},
    ) => {
      const f = datos[t].find((x) => cumple(x, a.where));
      return f ? elegir(f, a.select) : null;
    },
    findUnique: async (
      a: { where?: Fila; select?: Record<string, boolean> } = {},
    ) => {
      const f = datos[t].find((x) => cumple(x, a.where));
      return f ? elegir(f, a.select) : null;
    },
    findMany: async (
      a: { where?: Fila; select?: Record<string, boolean> } = {},
    ) =>
      datos[t]
        .filter((x) => cumple(x, a.where))
        .map((f) => elegir(f, a.select)),
    update: async (a: { where: { id: string }; data: Fila }) => {
      const f = datos[t].find((x) => x.id === a.where.id);
      if (!f)
        throw Object.assign(new Error("Record not found"), { code: "P2025" });
      if (t === "product")
        updatesProducto.push({ id: a.where.id, data: { ...a.data } });
      Object.assign(f, a.data);
      return { ...f };
    },
    updateMany: async (a: { where: Fila; data: Fila }) => {
      const filas = datos[t].filter((x) => cumple(x, a.where));
      for (const f of filas) Object.assign(f, a.data);
      return { count: filas.length };
    },
  });
  const tablas = Object.fromEntries(
    NOMBRES.map((n) => [n, delegado(n)]),
  ) as Record<Tabla, ReturnType<typeof delegado>>;
  const prisma = {
    ...tablas,
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const copia = Object.fromEntries(
        NOMBRES.map((n) => [n, datos[n].map((f) => ({ ...f }))]),
      );
      const largo = updatesProducto.length;
      try {
        return await fn(tablas);
      } catch (e) {
        for (const n of NOMBRES) datos[n] = copia[n] as Fila[];
        updatesProducto.length = largo;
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
    },
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));

const A = await import("./avisos");

// ── Datos de prueba ──────────────────────────────────────────────────────────────────────

/** Costo 1000 → 1100 (sube 10 %), precio 3000 (ganancia 200 %): el precio nuevo es 3300. */
function producto(
  id: string,
  workspaceId: string,
  extra: Record<string, unknown> = {},
) {
  B.datos.product.push({
    id,
    workspaceId,
    name: `Producto ${id}`,
    isActive: true,
    costArs: "1100.00",
    priceArs: "3000.00",
    marginPct: "172.73",
    ...extra,
  });
}

let reloj = 0;
function aviso(
  id: string,
  workspaceId: string,
  productIds: string[],
  extra: Record<string, unknown> = {},
) {
  B.datos.fotofficeAvisoListaLab.push({
    id,
    workspaceId,
    proveedorId: "prov1",
    listaId: `lista-${id}`,
    estado: "PENDIENTE",
    createdAt: new Date(1_000_000 + ++reloj * 1000),
    resueltoAt: null,
    resueltoPorUserId: null,
    resumen: {
      proveedorNombre: "Dicro",
      version: 2,
      cambios: productIds.map((p) => ({
        productId: p,
        nombre: `Producto ${p}`,
        costoAntesMinor: 100_000,
        costoNuevoMinor: 110_000,
      })),
      promedioPct: 10,
      sube: true,
      nuevos: 0,
      desaparecidos: [],
      privadaManda: false,
    },
    ...extra,
  });
}

const prod = (id: string) => B.datos.product.find((p) => p.id === id)!;
const estado = (id: string) =>
  B.datos.fotofficeAvisoListaLab.find((a) => a.id === id)!.estado;

beforeEach(() => B.vaciar());

// ── actualizarPreciosDelAviso ────────────────────────────────────────────────────────────

describe("actualizarPreciosDelAviso", () => {
  it("solo aplica los elegidos", async () => {
    producto("p1", "w1");
    producto("p2", "w1");
    aviso("a1", "w1", ["p1", "p2"]);

    const r = await A.actualizarPreciosDelAviso("w1", "a1", ["p1"], 9);

    expect(r).toEqual({ ok: true, actualizados: 1 });
    expect(prod("p1").priceArs).toBe("3300.00");
    expect(prod("p1").marginPct).toBe("200.00");
    expect(prod("p2").priceArs).toBe("3000.00");
    expect(prod("p2").marginPct).toBe("172.73");
    expect(estado("a1")).toBe("ACTUALIZADO");
    expect(B.datos.fotofficeAvisoListaLab[0]!.resueltoPorUserId).toBe(9);
  });

  it("no aplica dos veces", async () => {
    producto("p1", "w1");
    aviso("a1", "w1", ["p1"]);

    const primera = await A.actualizarPreciosDelAviso("w1", "a1", ["p1"], 9);
    const segunda = await A.actualizarPreciosDelAviso("w1", "a1", ["p1"], 9);

    expect(primera).toEqual({ ok: true, actualizados: 1 });
    expect(segunda.ok).toBe(false);
    expect(B.updatesProducto).toHaveLength(1);
  });

  it("no aplica dos veces aunque el estado cambie entre la lectura y la escritura", async () => {
    producto("p1", "w1");
    aviso("a1", "w1", ["p1"]);
    // Otro clic ya resolvió el aviso justo después de que éste lo leyó.
    const original = B.prisma.fotofficeAvisoListaLab.findFirst;
    B.prisma.fotofficeAvisoListaLab.findFirst = async (a) => {
      const r = await original(a);
      B.datos.fotofficeAvisoListaLab[0]!.estado = "ACTUALIZADO";
      return r;
    };
    try {
      const r = await A.actualizarPreciosDelAviso("w1", "a1", ["p1"], 9);
      expect(r.ok).toBe(false);
      expect(B.updatesProducto).toHaveLength(0);
    } finally {
      B.prisma.fotofficeAvisoListaLab.findFirst = original;
    }
  });

  it("otro workspace → error", async () => {
    producto("p1", "w1");
    aviso("a1", "w1", ["p1"]);

    const r = await A.actualizarPreciosDelAviso("w2", "a1", ["p1"], 9);

    expect(r.ok).toBe(false);
    expect(estado("a1")).toBe("PENDIENTE");
    expect(prod("p1").priceArs).toBe("3000.00");
  });

  it("ignora productos que no son del aviso", async () => {
    producto("p1", "w1");
    producto("otro", "w1");
    aviso("a1", "w1", ["p1"]);

    const r = await A.actualizarPreciosDelAviso("w1", "a1", ["otro"], 9);

    expect(r).toEqual({ ok: true, actualizados: 0 });
    expect(prod("otro").priceArs).toBe("3000.00");
  });

  it("un producto de precio a mano tildado: escribe el precio y sigue sin margen", async () => {
    producto("p1", "w1", { marginPct: null });
    aviso("a1", "w1", ["p1"]);

    const r = await A.actualizarPreciosDelAviso("w1", "a1", ["p1"], 9);

    expect(r).toEqual({ ok: true, actualizados: 1 });
    expect(prod("p1").priceArs).not.toBe("3000.00");
    expect(prod("p1").marginPct).toBeNull();
    expect(B.updatesProducto[0]!.data).not.toHaveProperty("marginPct");
  });

  it("sin productos elegidos → error y el aviso queda pendiente", async () => {
    producto("p1", "w1");
    aviso("a1", "w1", ["p1"]);
    const r = await A.actualizarPreciosDelAviso("w1", "a1", [], 9);
    expect(r.ok).toBe(false);
    expect(estado("a1")).toBe("PENDIENTE");
  });
});

describe("dejarAvisoAsi", () => {
  it("pasa a DEJADO una sola vez y no toca precios", async () => {
    producto("p1", "w1");
    aviso("a1", "w1", ["p1"]);
    expect(await A.dejarAvisoAsi("w1", "a1", 9)).toBe(true);
    expect(estado("a1")).toBe("DEJADO");
    expect(await A.dejarAvisoAsi("w1", "a1", 9)).toBe(false);
    expect(prod("p1").priceArs).toBe("3000.00");
  });

  it("otro workspace → false", async () => {
    aviso("a1", "w1", []);
    expect(await A.dejarAvisoAsi("w2", "a1", 9)).toBe(false);
    expect(estado("a1")).toBe("PENDIENTE");
  });
});

describe("avisosPendientes y títulos", () => {
  const base = {
    proveedorNombre: "Dicro",
    version: 2,
    cambios: [],
    promedioPct: 0,
    sube: false,
    nuevos: 0,
    desaparecidos: [],
    privadaManda: false,
  };
  const cambios = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      productId: `p${i}`,
      nombre: `P${i}`,
      costoAntesMinor: 100,
      costoNuevoMinor: 110,
    }));

  it("título si sube", () => {
    expect(
      A.tituloAviso({
        ...base,
        cambios: cambios(14),
        promedioPct: 10,
        sube: true,
      }),
    ).toBe("Dicro subió 10 % promedio en 14 productos. Tu ganancia bajó.");
  });

  it("título si baja usa el valor absoluto", () => {
    expect(
      A.tituloAviso({
        ...base,
        cambios: cambios(3),
        promedioPct: -5,
        sube: false,
      }),
    ).toBe("Dicro bajó 5 % promedio en 3 productos.");
  });

  it("sin cambios de costo, habla de lo que haya", () => {
    expect(A.tituloAviso({ ...base, nuevos: 2 })).toBe(
      "Dicro: 2 productos nuevos del laboratorio.",
    );
  });

  it("lista solo los pendientes del workspace", async () => {
    aviso("a1", "w1", ["p1"]);
    aviso("a2", "w1", ["p1"], { estado: "DEJADO" });
    aviso("a3", "w2", ["p1"]);
    const r = await A.avisosPendientes("w1");
    expect(r).toEqual([
      {
        id: "a1",
        listaId: "lista-a1",
        texto: "Dicro subió 10 % promedio en 1 producto. Tu ganancia bajó.",
      },
    ]);
  });
});

describe("usarListaCompartida", () => {
  function escenario(extra: Record<string, unknown> = {}) {
    B.datos.fotofficeListaProveedor.push({
      id: "lista-a1",
      workspaceId: "w1",
      proveedorId: "prov1",
      origen: "COMPARTIDA",
      labVersion: 2,
    });
    // La lista compartida trae costo 1200 para un producto que tiene costo 1000 y precio 3000.
    producto("p1", "w1", {
      costArs: "1000.00",
      marginPct: "200.00",
      preferredProveedorId: "prov1",
    });
    B.datos.fotofficeListaProveedorEmparejamiento.push({
      listaId: "lista-a1",
      productId: "p1",
      factor: "1",
      item: { costoArs: "1200.00" },
    });
    aviso("a1", "w1", [], { ...extra });
    (
      B.datos.fotofficeAvisoListaLab[0]!.resumen as Record<string, unknown>
    ).privadaManda = true;
  }

  it("aplica el costo sin tocar el precio y rearma el aviso", async () => {
    escenario();
    const r = await A.usarListaCompartida("w1", "a1");
    expect(r).toEqual({ ok: true, cambios: 1 });
    expect(prod("p1").costArs).toBe("1200.00");
    expect(prod("p1").priceArs).toBe("3000.00");
    const resumen = B.datos.fotofficeAvisoListaLab[0]!.resumen as {
      privadaManda: boolean;
      cambios: unknown[];
      promedioPct: number;
      sube: boolean;
    };
    expect(resumen.privadaManda).toBe(false);
    expect(resumen.cambios).toHaveLength(1);
    expect(resumen.promedioPct).toBe(20);
    expect(resumen.sube).toBe(true);
    expect(estado("a1")).toBe("PENDIENTE");
    // La lista compartida pasa a contar como aplicada: la próxima versión ya no la frena la privada.
    expect(B.datos.fotofficeListaProveedor[0]!.aplicadaAt).toBeInstanceOf(Date);
  });

  it("otro workspace → error y no toca nada", async () => {
    escenario();
    const r = await A.usarListaCompartida("w2", "a1");
    expect(r.ok).toBe(false);
    expect(prod("p1").costArs).toBe("1000.00");
  });
});

describe("avisos encadenados del mismo proveedor", () => {
  /** v2: costo 1000 → 1100; v3: 1100 → 1200. Precio 3000 (ganancia 200 % sobre 1000). El costo actual es 1200. */
  function encadenados() {
    producto("p1", "w1", { costArs: "1200.00", marginPct: "150.00" });
    aviso("v2", "w1", ["p1"]);
    aviso("v3", "w1", ["p1"]);
    const c = (B.datos.fotofficeAvisoListaLab[1]!.resumen as { cambios: Record<string, number>[] }).cambios[0]!;
    c.costoAntesMinor = 110_000;
    c.costoNuevoMinor = 120_000;
  }

  it("Actualizar sobre el más reciente conserva la ganancia original y resuelve los dos", async () => {
    encadenados();
    const r = await A.actualizarPreciosDelAviso("w1", "v3", ["p1"], 9);
    expect(r).toEqual({ ok: true, actualizados: 1 });
    // 3000 / 1000 = 200 % sobre 1200 → 3600 (y no 3600 / 1100 sobre 1200).
    expect(prod("p1").priceArs).toBe("3600.00");
    expect(prod("p1").marginPct).toBe("200.00");
    expect(estado("v2")).toBe("ACTUALIZADO");
    expect(estado("v3")).toBe("ACTUALIZADO");
  });

  it("un segundo Actualizar sobre el aviso viejo da error y no cambia nada", async () => {
    encadenados();
    await A.actualizarPreciosDelAviso("w1", "v3", ["p1"], 9);
    const r = await A.actualizarPreciosDelAviso("w1", "v2", ["p1"], 9);
    expect(r.ok).toBe(false);
    expect(prod("p1").priceArs).toBe("3600.00");
    expect(B.updatesProducto).toHaveLength(1);
  });

  it("Actualizar sobre el aviso viejo une el grupo igual", async () => {
    encadenados();
    const r = await A.actualizarPreciosDelAviso("w1", "v2", ["p1"], 9);
    expect(r).toEqual({ ok: true, actualizados: 1 });
    expect(prod("p1").priceArs).toBe("3600.00");
    expect(estado("v3")).toBe("ACTUALIZADO");
  });

  it("la vista previa une los cambios", async () => {
    encadenados();
    const v = await A.leerAviso("w1", "v2");
    expect(v!.filas.map((f) => f.precioNuevoMinor)).toEqual([360_000]);
    expect(v!.listaId).toBe("lista-v3");
  });

  it("Dejar así cierra todos los pendientes del proveedor", async () => {
    encadenados();
    expect(await A.dejarAvisoAsi("w1", "v3", 9)).toBe(true);
    expect(estado("v2")).toBe("DEJADO");
    expect(estado("v3")).toBe("DEJADO");
  });

  it("Usar la lista compartida no cierra el aviso viejo y conserva su costo original", async () => {
    // v2 (1000 → 1100) quedó pendiente; el estudio cargó una lista propia con 1150; llega v3 con privadaManda.
    producto("p1", "w1", { costArs: "1150.00", marginPct: "160.87", preferredProveedorId: "prov1" });
    aviso("v2", "w1", ["p1"]);
    aviso("v3", "w1", []);
    (B.datos.fotofficeAvisoListaLab[1]!.resumen as Record<string, unknown>).privadaManda = true;
    B.datos.fotofficeListaProveedor.push({ id: "lista-v3", workspaceId: "w1", proveedorId: "prov1", origen: "COMPARTIDA", labVersion: 3 });
    B.datos.fotofficeListaProveedorEmparejamiento.push({ listaId: "lista-v3", productId: "p1", factor: "1", item: { costoArs: "1200.00" } });

    expect(await A.usarListaCompartida("w1", "v3")).toEqual({ ok: true, cambios: 1 });
    expect(estado("v2")).toBe("PENDIENTE");
    expect(prod("p1").costArs).toBe("1200.00");

    // 3000 / 1000 = 200 % sobre 1200 → 3600 (y no 3000 / 1150 sobre 1200).
    expect(await A.actualizarPreciosDelAviso("w1", "v3", ["p1"], 9)).toEqual({ ok: true, actualizados: 1 });
    expect(prod("p1").priceArs).toBe("3600.00");
    expect(estado("v2")).toBe("ACTUALIZADO");
  });

  it("avisosPendientes devuelve uno por proveedor (el más reciente)", async () => {
    encadenados();
    aviso("otro", "w1", ["p1"], { proveedorId: "prov2" });
    const r = await A.avisosPendientes("w1");
    expect(r.map((x) => x.id).sort()).toEqual(["otro", "v3"]);
  });
});
