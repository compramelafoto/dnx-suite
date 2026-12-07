import { beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => {
  class ErrorConocido extends Error {
    code: string;
    constructor(code: string) {
      super(code);
      this.code = code;
    }
  }
  return {
    ErrorConocido,
    findFirst: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    updateMany: vi.fn(),
    contarListas: vi.fn(),
  };
});

vi.mock("@repo/db", () => ({
  Prisma: { PrismaClientKnownRequestError: H.ErrorConocido },
  prisma: { fotofficeProveedor: { findFirst: H.findFirst, findMany: H.findMany, create: H.create, updateMany: H.updateMany },
    fotofficeListaProveedor: { count: H.contarListas },
  },
}));

const { agregarLabDelDirectorio, vincularProveedorALab } = await import("./repositorio");

const LAB = {
  id: 7,
  nombre: "Dicrocolor",
  ciudad: "Rosario",
  provincia: "Santa Fe",
  email: "pedidos@dicrocolor.com",
  telefono: "341 555",
  logoUrl: null,
  duenio: "LAB" as const,
  version: 2,
};

beforeEach(() => {
  vi.resetAllMocks();
  H.findFirst.mockResolvedValue(null);
  H.findMany.mockResolvedValue([]);
  H.contarListas.mockResolvedValue(0);
});

describe("agregarLabDelDirectorio", () => {
  it("crea con labId y datos del directorio", async () => {
    H.create.mockResolvedValue({ id: "p1" });
    const r = await agregarLabDelDirectorio("w1", LAB);
    expect(r).toEqual({ ok: true, id: "p1" });
    expect(H.create).toHaveBeenCalledWith({
      data: { workspaceId: "w1", labId: 7, name: "Dicrocolor", email: "pedidos@dicrocolor.com", phone: "341 555" },
      select: { id: true },
    });
  });

  it("mismo nombre → vincula sin duplicar", async () => {
    H.findMany.mockResolvedValue([{ id: "p9", name: "  DICROCÓLOR".replace("Ó", "O"), labId: null }]);
    H.updateMany.mockResolvedValue({ count: 1 });
    const r = await agregarLabDelDirectorio("w1", LAB);
    expect(r).toEqual({ ok: true, id: "p9" });
    expect(H.create).not.toHaveBeenCalled();
    expect(H.updateMany).toHaveBeenCalledWith({ where: { id: "p9", workspaceId: "w1" }, data: { labId: 7 } });
  });

  it("mismo labId → devuelve el existente", async () => {
    H.findFirst.mockResolvedValue({ id: "p5" });
    const r = await agregarLabDelDirectorio("w1", LAB);
    expect(r).toEqual({ ok: true, id: "p5" });
    expect(H.create).not.toHaveBeenCalled();
    expect(H.updateMany).not.toHaveBeenCalled();
  });

  it("si el nombre ya es de otro laboratorio, avisa en vez de lanzar", async () => {
    H.findMany.mockResolvedValue([{ id: "p9", name: "Dicrocolor", labId: 3 }]);
    const r = await agregarLabDelDirectorio("w1", LAB);
    expect(r.ok).toBe(false);
    expect(H.create).not.toHaveBeenCalled();
  });
});

describe("vincularProveedorALab", () => {
  const proveedorCon = (labId: number | null) => H.findFirst.mockResolvedValue({ labId });

  it("vincula uno sin laboratorio y devuelve true", async () => {
    proveedorCon(null);
    H.updateMany.mockResolvedValue({ count: 1 });
    expect(await vincularProveedorALab("w1", "p1", 7)).toBe(true);
    expect(H.updateMany).toHaveBeenCalledWith({ where: { id: "p1", workspaceId: "w1" }, data: { labId: 7 } });
  });

  it("cambiar a otro laboratorio → false y sin cambios", async () => {
    proveedorCon(3);
    expect(await vincularProveedorALab("w1", "p1", 7)).toBe(false);
    expect(H.updateMany).not.toHaveBeenCalled();
  });

  it("volver a poner el mismo laboratorio → ok", async () => {
    proveedorCon(7);
    H.updateMany.mockResolvedValue({ count: 1 });
    expect(await vincularProveedorALab("w1", "p1", 7)).toBe(true);
  });

  it("desvincular sin listas compartidas → ok", async () => {
    proveedorCon(7);
    H.contarListas.mockResolvedValue(0);
    H.updateMany.mockResolvedValue({ count: 1 });
    expect(await vincularProveedorALab("w1", "p1", null)).toBe(true);
    expect(H.contarListas).toHaveBeenCalledWith({ where: { proveedorId: "p1", origen: "COMPARTIDA" } });
  });

  it("desvincular con una lista COMPARTIDA → false y sin cambios", async () => {
    proveedorCon(7);
    H.contarListas.mockResolvedValue(1);
    expect(await vincularProveedorALab("w1", "p1", null)).toBe(false);
    expect(H.updateMany).not.toHaveBeenCalled();
  });

  it("devuelve false si el proveedor no existe", async () => {
    H.findFirst.mockResolvedValue(null);
    expect(await vincularProveedorALab("w1", "nada", 7)).toBe(false);
    expect(H.updateMany).not.toHaveBeenCalled();
  });

  it("devuelve false si el laboratorio ya está en otro proveedor (único)", async () => {
    proveedorCon(null);
    H.updateMany.mockRejectedValue(new H.ErrorConocido("P2002"));
    expect(await vincularProveedorALab("w1", "p1", 7)).toBe(false);
  });

  it("otros errores se propagan", async () => {
    proveedorCon(null);
    H.updateMany.mockRejectedValue(new Error("caída"));
    await expect(vincularProveedorALab("w1", "p1", 7)).rejects.toThrow("caída");
  });
});
