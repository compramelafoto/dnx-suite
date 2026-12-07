import { beforeEach, describe, expect, it, vi } from "vitest";

/** Base falsa mínima: una tabla de listas con `findFirst` y `updateMany` por igualdad / `in`. */
const B = vi.hoisted(() => {
  type Fila = Record<string, unknown>;
  const datos = { listas: [] as Fila[] };
  const cumple = (f: Fila, where: Fila = {}) =>
    Object.entries(where).every(([k, c]) =>
      c && typeof c === "object" && "in" in (c as object) ? ((c as { in: unknown[] }).in).includes(f[k]) : f[k] === c,
    );
  const prisma = {
    fotofficeListaProveedor: {
      findFirst: async (a: { where: Fila }) => datos.listas.find((f) => cumple(f, a.where)) ?? null,
      updateMany: async (a: { where: Fila; data: Fila }) => {
        const filas = datos.listas.filter((f) => cumple(f, a.where));
        for (const f of filas) Object.assign(f, a.data);
        return { count: filas.length };
      },
    },
  };
  return { prisma, datos };
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));

const { publicarParaTodos } = await import("./publicar");

const SUPER = { id: 7, globalRole: "SUPER_ADMIN" } as never;
const COMUN = { id: 8, globalRole: "USER" } as never;

function lista(extra: Record<string, unknown> = {}) {
  B.datos.listas.push({
    id: "l1",
    workspaceId: "w1",
    origen: "PRIVADA",
    estado: "BORRADOR",
    vigencia: "2026-12",
    nombreArchivo: "lista.pdf",
    proveedor: { labId: 5 },
    items: [
      {
        fila: 1, tipo: "PRODUCTO", categoria: "Impresiones", producto: "Foto 10x15", modelo: null, medida: "10x15", variante: null,
        cantidadMinima: null, unidad: "unidad", costoArs: "123.45", codigoProveedor: "A1", notas: null, clave: "k1",
      },
    ],
    ...extra,
  });
}
const origen = () => B.datos.listas[0].origen;

beforeEach(() => {
  B.datos.listas = [];
});

describe("publicarParaTodos", () => {
  it("no super admin: NO_PERMITIDO sin llamar a CLF", async () => {
    lista();
    const publicar = vi.fn();
    const r = await publicarParaTodos("w1", "l1", COMUN, {}, { publicar });
    expect(r).toEqual({ ok: false, motivo: "NO_PERMITIDO" });
    expect(publicar).not.toHaveBeenCalled();
    expect(origen()).toBe("PRIVADA");
  });

  it("proveedor sin labId: NO_PERMITIDO", async () => {
    lista({ proveedor: { labId: null } });
    const publicar = vi.fn();
    expect(await publicarParaTodos("w1", "l1", SUPER, {}, { publicar })).toEqual({ ok: false, motivo: "NO_PERMITIDO" });
    expect(publicar).not.toHaveBeenCalled();
  });

  it("lista de otro workspace, no privada o descartada: NO_PERMITIDO", async () => {
    for (const extra of [{ workspaceId: "w2" }, { origen: "COMPARTIDA" }, { origen: "PUBLICADA" }, { estado: "DESCARTADA" }]) {
      B.datos.listas = [];
      lista(extra);
      const publicar = vi.fn();
      expect(await publicarParaTodos("w1", "l1", SUPER, {}, { publicar })).toEqual({ ok: false, motivo: "NO_PERMITIDO" });
      expect(publicar).not.toHaveBeenCalled();
    }
  });

  it("ok: manda los renglones en centavos y pasa la lista a PUBLICADA", async () => {
    lista();
    const publicar = vi.fn(async () => ({ ok: true as const, version: 4 }));
    const r = await publicarParaTodos("w1", "l1", SUPER, { uniones: { a: "b" }, confirmarCaida: true }, { publicar });
    expect(r).toEqual({ ok: true, version: 4 });
    expect(origen()).toBe("PUBLICADA");
    const [labId, cuerpo] = publicar.mock.calls[0] as unknown as [number, Record<string, unknown>];
    expect(labId).toBe(5);
    expect(cuerpo).toMatchObject({ vigencia: "2026-12", nombreArchivo: "lista.pdf", uniones: { a: "b" }, confirmarCaida: true, cargadaPorUserId: 7 });
    expect((cuerpo.renglones as { costoMinor: number }[])[0]).toMatchObject({ fila: 1, producto: "Foto 10x15", costoMinor: 12345, clave: "k1" });
  });

  it("vigencia con un mes fuera de 01-12: ERROR claro sin llamar a CLF", async () => {
    for (const vigencia of ["2026-13", "2026-00", "2026-1", "diciembre"]) {
      B.datos.listas = [];
      lista({ vigencia });
      const publicar = vi.fn();
      const r = await publicarParaTodos("w1", "l1", SUPER, {}, { publicar });
      expect(r).toEqual({
        ok: false,
        motivo: "ERROR",
        error: `La vigencia de la lista («${vigencia}») no es un mes válido: tiene que ser año y mes, del 01 al 12 (por ejemplo 2026-12).`,
      });
      expect(publicar).not.toHaveBeenCalled();
      expect(origen()).toBe("PRIVADA");
    }
  });

  it("una lista aplicada también se publica", async () => {
    lista({ estado: "APLICADA" });
    const publicar = vi.fn(async () => ({ ok: true as const, version: 1 }));
    expect((await publicarParaTodos("w1", "l1", SUPER, {}, { publicar })).ok).toBe(true);
    expect(origen()).toBe("PUBLICADA");
  });

  it("UNIR, CAIDA, LAB_DUENIO, VERSION y ERROR: no cambian el origen y se devuelven tal cual", async () => {
    const casos = [
      { ok: false as const, motivo: "UNIR" as const, paresPosibles: [] },
      { ok: false as const, motivo: "CAIDA" as const, anteriores: 10, nuevos: 3 },
      { ok: false as const, motivo: "LAB_DUENIO" as const },
      { ok: false as const, motivo: "VERSION" as const },
      { ok: false as const, motivo: "ERROR" as const, error: "x" },
    ];
    for (const res of casos) {
      B.datos.listas = [];
      lista();
      const publicar = vi.fn(async () => res);
      expect(await publicarParaTodos("w1", "l1", SUPER, {}, { publicar })).toEqual(res);
      expect(origen()).toBe("PRIVADA");
    }
  });

  it("si la lista ya no es PRIVADA al volver CLF, no la toca", async () => {
    lista();
    const publicar = vi.fn(async () => {
      B.datos.listas[0].origen = "COMPARTIDA";
      return { ok: true as const, version: 2 };
    });
    await publicarParaTodos("w1", "l1", SUPER, {}, { publicar });
    expect(origen()).toBe("COMPARTIDA");
  });
});
