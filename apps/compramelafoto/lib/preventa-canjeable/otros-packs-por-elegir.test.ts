import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  unico: vi.fn(),
  varios: vi.fn(),
  alumnos: vi.fn(),
  puedeElegir: vi.fn(),
  leerToken: vi.fn(),
  crearToken: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    order: { findUnique: (...a: unknown[]) => m.unico(...a), findMany: (...a: unknown[]) => m.varios(...a) },
    preCompraOrder: { findMany: (...a: unknown[]) => m.alumnos(...a) },
  },
  OrderOrigin: { PREVENTA_PACK: "PREVENTA_PACK" },
  OrderStatus: { PAID: "PAID" },
}));
vi.mock("@/lib/schools/quien-elige-las-fotos", () => ({ familiaPuedeElegir: () => m.puedeElegir() }));
vi.mock("@/lib/schools/quien-elige-las-fotos-server", () => ({ cargarRegla: vi.fn().mockResolvedValue({}) }));
vi.mock("@/lib/preventa-canjeable/pack-access-tokens", () => ({
  getOrderIdForPackAccessToken: (...a: unknown[]) => m.leerToken(...a),
  createPackAccessTokenForOrder: (...a: unknown[]) => m.crearToken(...a),
}));
import { NextRequest } from "next/server";
import { cargarOtrosPacksPorElegir } from "./otros-packs-por-elegir";
import { GET } from "@/app/canje/preventa/[token]/otro/[orderId]/route";

const base = {
  albumId: 1411,
  buyerEmail: "andrea@example.com",
  buyerPhone: "01155550101",
  origin: "PREVENTA_PACK",
  status: "PAID",
  isTest: false,
};
const actual = { ...base, id: 7428, redemptionOrderId: 10727, album: { deletedAt: null, isHidden: false } };
const pendiente = {
  ...base,
  id: 7411,
  redemptionOrderId: null,
  preventaPackSnapshotJson: { packName: "Pack 5 fotos" },
  preCompraPaymentRef: "750",
};

beforeEach(() => {
  Object.values(m).forEach((f) => f.mockReset());
  m.unico.mockResolvedValue(actual);
  m.varios.mockResolvedValue([pendiente]);
  m.alumnos.mockResolvedValue([{ id: 750, studentFirstName: "David", studentLastName: "K" }]);
  m.puedeElegir.mockReturnValue(true);
  m.leerToken.mockResolvedValue({ ok: true, orderId: 7428 });
  m.crearToken.mockResolvedValue({ token: "nuevo", expiresAt: new Date() });
});

describe("cargarOtrosPacksPorElegir", () => {
  it("trae la otra compra con el nombre del alumno", async () => {
    expect(await cargarOtrosPacksPorElegir(7428)).toEqual([
      { orderId: 7411, packName: "Pack 5 fotos", alumno: "David K" },
    ]);
  });
  it("si elige el fotógrafo, no le pide nada a la familia", async () => {
    m.puedeElegir.mockReturnValue(false);
    expect(await cargarOtrosPacksPorElegir(7428)).toEqual([]);
  });
  it("con la galería borrada u oculta, nada", async () => {
    m.unico.mockResolvedValue({ ...actual, album: { deletedAt: null, isHidden: true } });
    expect(await cargarOtrosPacksPorElegir(7428)).toEqual([]);
  });
  it("si falla la base, el canje sigue sin la ayuda", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.varios.mockRejectedValue(new Error("caída"));
    expect(await cargarOtrosPacksPorElegir(7428)).toEqual([]);
  });
});

describe("pasar de un pack a otro", () => {
  const ir = async (orderId: string) => {
    const r = await GET(new NextRequest(`https://clf.test/canje/preventa/viejo/otro/${orderId}`), {
      params: Promise.resolve({ token: "viejo", orderId }),
    });
    return r.headers.get("location");
  };
  it("abre el otro pack sin anular los links que ya llegaron por correo", async () => {
    expect(await ir("7411")).toBe("https://clf.test/canje/preventa/nuevo");
    expect(m.crearToken).toHaveBeenCalledWith(7411, { revokeExisting: false });
  });
  it("un pedido que no es de la familia vuelve al mismo lugar y no crea ningún acceso", async () => {
    expect(await ir("9999")).toBe("https://clf.test/canje/preventa/viejo");
    expect(m.crearToken).not.toHaveBeenCalled();
  });
  it("un link vencido no abre nada", async () => {
    m.leerToken.mockResolvedValue({ ok: false, error: "expired" });
    expect(await ir("7411")).toBe("https://clf.test/canje/preventa/viejo");
    expect(m.varios).not.toHaveBeenCalled();
    expect(m.crearToken).not.toHaveBeenCalled();
  });
});
