import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  enabled: vi.fn(),
  parseCookie: vi.fn(),
  faceByOrder: vi.fn(),
  faceByKey: vi.fn(),
  faceUpdate: vi.fn(),
  grantById: vi.fn(),
  grantLatest: vi.fn(),
  detections: vi.fn(),
  added: vi.fn(),
  createMany: vi.fn(),
}));

vi.mock("./print-gift-config", () => ({ isPrintGiftEnabled: (...a: unknown[]) => m.enabled(...a) }));
vi.mock("@/lib/hidden-album-audit", () => ({ parseGrantCookie: (...a: unknown[]) => m.parseCookie(...a) }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    growingPackFace: {
      findUnique: (args: { where: { orderId?: number; selectionSessionId?: string } }) =>
        args.where.orderId != null ? m.faceByOrder(args) : m.faceByKey(args),
      update: (...a: unknown[]) => m.faceUpdate(...a),
    },
    hiddenAlbumGrant: {
      findUnique: (...a: unknown[]) => m.grantById(...a),
      findFirst: (...a: unknown[]) => m.grantLatest(...a),
    },
    faceDetection: { findMany: (...a: unknown[]) => m.detections(...a) },
    orderAddedPhoto: {
      findMany: (...a: unknown[]) => m.added(...a),
      createMany: (...a: unknown[]) => m.createMany(...a),
    },
  },
}));

import { applyPrintGiftToOrder } from "./apply-print-gift-to-order";

const KEY = "print-gift:123e4567-e89b-12d3-a456-426614174000";
const noBuyer = { grantCookie: null, guestId: null, userId: null };
const printItems = [
  { productType: "PRINT", quantity: 1, photoId: 100 },
  { productType: "DIGITAL", quantity: 1, photoId: 100 },
];

beforeEach(() => {
  Object.values(m).forEach((f) => f.mockReset());
  m.enabled.mockResolvedValue(true);
  m.parseCookie.mockReturnValue(null);
  m.faceByOrder.mockResolvedValue(null);
  m.faceByKey.mockResolvedValue(null);
  m.grantById.mockResolvedValue(null);
  m.grantLatest.mockResolvedValue(null);
  m.detections.mockResolvedValue([]);
  m.added.mockResolvedValue([]);
  m.createMany.mockImplementation(async (args: { data: unknown[] }) => ({ count: args.data.length }));
});

describe("applyPrintGiftToOrder", () => {
  it("sin impresas no hace nada (ni consulta la opción)", async () => {
    const r = await applyPrintGiftToOrder({
      orderId: 1,
      albumId: 1891,
      items: [{ productType: "DIGITAL", quantity: 1, photoId: 5 }],
      faceKey: KEY,
      buyer: noBuyer,
    });
    expect(r).toEqual({ applied: false, reason: "no_print" });
    expect(m.enabled).not.toHaveBeenCalled();
    expect(m.faceUpdate).not.toHaveBeenCalled();
  });

  it("con la opción apagada no toca nada", async () => {
    m.enabled.mockResolvedValue(false);
    const r = await applyPrintGiftToOrder({ orderId: 1, albumId: 1891, items: printItems, faceKey: KEY, buyer: noBuyer });
    expect(r).toEqual({ applied: false, reason: "disabled" });
    expect(m.faceUpdate).not.toHaveBeenCalled();
    expect(m.createMany).not.toHaveBeenCalled();
  });

  it("ata al pedido la selfie subida en la compra", async () => {
    m.faceByKey.mockResolvedValue({
      id: 7,
      albumId: 1891,
      albumPackId: "print-gift",
      faceId: "f1",
      biometricDeletedAt: null,
      orderId: null,
      order: null,
    });
    const r = await applyPrintGiftToOrder({ orderId: 55, albumId: 1891, items: printItems, faceKey: KEY, buyer: noBuyer });
    expect(r).toEqual({ applied: true, faceLinked: true, grantPhotosAdded: 0 });
    expect(m.faceUpdate).toHaveBeenCalledWith({
      where: { id: 7 },
      data: { orderId: 55, lastSyncedAt: null },
    });
  });

  it("no ata una selfie de otro álbum", async () => {
    m.faceByKey.mockResolvedValue({
      id: 7,
      albumId: 999,
      albumPackId: "print-gift",
      faceId: "f1",
      biometricDeletedAt: null,
      orderId: null,
      order: null,
    });
    const r = await applyPrintGiftToOrder({ orderId: 55, albumId: 1891, items: printItems, faceKey: KEY, buyer: noBuyer });
    expect(r).toEqual({ applied: true, faceLinked: false, grantPhotosAdded: 0 });
    expect(m.faceUpdate).not.toHaveBeenCalled();
  });

  it("ignora una llave que no es del regalo", async () => {
    await applyPrintGiftToOrder({ orderId: 55, albumId: 1891, items: printItems, faceKey: "otra-cosa", buyer: noBuyer });
    expect(m.faceByKey).not.toHaveBeenCalled();
  });

  it("si el pedido ya tiene selfie (pack que se va sumando), no busca otra", async () => {
    m.faceByOrder.mockResolvedValue({ id: 3 });
    const r = await applyPrintGiftToOrder({ orderId: 55, albumId: 1891, items: printItems, faceKey: KEY, buyer: noBuyer });
    expect(r).toMatchObject({ applied: true, faceLinked: true });
    expect(m.faceByKey).not.toHaveBeenCalled();
    expect(m.faceUpdate).not.toHaveBeenCalled();
  });

  it("suma ya mismo las fotos con cara del permiso de selfie, filtradas por álbum y sin repetir", async () => {
    m.parseCookie.mockReturnValue({ grantId: "g1", albumId: 1891, expiresAt: Date.now() + 1000 });
    m.grantById.mockResolvedValue({
      id: "g1",
      albumId: 1891,
      isRevoked: false,
      allowedPhotoIds: [100, 101, 102, 103, 104],
    });
    // 104 no tiene cara (o es de otro álbum): no vuelve de la consulta filtrada por álbum.
    m.detections.mockResolvedValue([{ photoId: 100 }, { photoId: 101 }, { photoId: 102 }, { photoId: 103 }]);
    m.added.mockResolvedValue([{ photoId: 103 }]);
    const now = new Date("2026-12-12T15:00:00Z");

    const r = await applyPrintGiftToOrder({
      orderId: 55,
      albumId: 1891,
      items: printItems,
      buyer: { grantCookie: "cookie", guestId: null, userId: null },
      now,
    });

    const detectionsWhere = m.detections.mock.calls[0][0].where;
    expect(detectionsWhere.photo).toEqual({ albumId: 1891, isRemoved: false });
    // 100 ya es digital del pedido, 103 ya estaba sumada.
    expect(m.createMany).toHaveBeenCalledWith({
      data: [
        { orderId: 55, photoId: 101, notifiedAt: now },
        { orderId: 55, photoId: 102, notifiedAt: now },
      ],
      skipDuplicates: true,
    });
    expect(r).toEqual({ applied: true, faceLinked: false, grantPhotosAdded: 2 });
  });

  it("no usa el permiso de otro álbum ni uno revocado", async () => {
    m.parseCookie.mockReturnValue({ grantId: "g1", albumId: 1891, expiresAt: Date.now() + 1000 });
    m.grantById.mockResolvedValue({ id: "g1", albumId: 1891, isRevoked: true, allowedPhotoIds: [101] });
    await applyPrintGiftToOrder({
      orderId: 55,
      albumId: 1891,
      items: printItems,
      buyer: { grantCookie: "cookie", guestId: null, userId: null },
    });
    expect(m.createMany).not.toHaveBeenCalled();

    m.parseCookie.mockReturnValue({ grantId: "g2", albumId: 2000, expiresAt: Date.now() + 1000 });
    await applyPrintGiftToOrder({
      orderId: 55,
      albumId: 1891,
      items: printItems,
      buyer: { grantCookie: "cookie", guestId: null, userId: null },
    });
    expect(m.grantById).toHaveBeenCalledTimes(1);
  });

  it("con la cookie vencida busca el último permiso del mismo visitante en este álbum", async () => {
    m.grantLatest.mockResolvedValue({ id: "g9", allowedPhotoIds: [201] });
    m.detections.mockResolvedValue([{ photoId: 201 }]);
    const r = await applyPrintGiftToOrder({
      orderId: 55,
      albumId: 1891,
      items: printItems,
      buyer: { grantCookie: null, guestId: "123e4567-e89b-12d3-a456-426614174000", userId: 8 },
    });
    const where = m.grantLatest.mock.calls[0][0].where;
    expect(where.albumId).toBe(1891);
    expect(where.isRevoked).toBe(false);
    expect(where.OR).toEqual([{ userId: 8 }, { guestId: "123e4567-e89b-12d3-a456-426614174000" }]);
    expect(r).toMatchObject({ grantPhotosAdded: 1 });
  });

  it("sin cookie ni visitante conocido no busca permisos", async () => {
    await applyPrintGiftToOrder({ orderId: 55, albumId: 1891, items: printItems, buyer: noBuyer });
    expect(m.grantLatest).not.toHaveBeenCalled();
    expect(m.createMany).not.toHaveBeenCalled();
  });
});
