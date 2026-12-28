import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ order: vi.fn(), tokens: vi.fn(), queue: vi.fn(), access: vi.fn() }));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    order: { findUnique: (...a: unknown[]) => m.order(...a), update: vi.fn() },
    schoolPhotoChosenByPhotographer: { findUnique: vi.fn().mockResolvedValue(null) },
  },
}));
vi.mock("@/lib/email-queue", () => ({
  queueEmail: (...a: unknown[]) => m.queue(...a),
  getOrCreateTemplate: vi.fn(),
}));
vi.mock("@/lib/download-tokens", () => ({ getOrderDownloadTokens: (...a: unknown[]) => m.tokens(...a) }));
vi.mock("@/lib/mercadopago/finalize-album-order-mp-approved", () => ({ runAlbumOrderPaidSideEffects: vi.fn() }));
vi.mock("@/lib/digital-download/load-download-center", () => ({
  getOrderDownloadCenterAccessToken: (...a: unknown[]) => m.access(...a),
}));

import { queueOrderConfirmationEmail } from "@/lib/order-confirmation-email";
import { completePreventaRedemption } from "@/lib/preventa-canjeable/complete-preventa-redemption";

const canje = (extra: Record<string, unknown> = {}) => ({
  id: 10612,
  createdAt: new Date(),
  buyerEmail: "familia@example.com",
  totalCents: 0,
  currency: "ARS",
  status: "PAID",
  albumId: 1901,
  album: { id: 1901, title: "Colación", userId: 1, user: { id: 1, name: "Mari", email: "m@example.com" }, selectedLab: null },
  items: [{ productType: "PRINT" }, { productType: "PRINT" }],
  addedPhotos: [],
  growingPackFace: null,
  ...extra,
});

beforeEach(() => {
  Object.values(m).forEach((f) => f.mockReset());
  m.tokens.mockResolvedValue([{ type: "CLIENT_DIGITAL", photoId: null, token: "abc123" }]);
  m.access.mockResolvedValue("abc123");
});

describe("correo de confirmación de un canje de sólo impresas", () => {
  it("con fotos de regalo ya sumadas lleva el enlace", async () => {
    m.order.mockResolvedValue(canje({ addedPhotos: [{ id: 1 }, { id: 2 }] }));
    await queueOrderConfirmationEmail(10612);
    const mail = m.queue.mock.calls[0][0];
    expect(mail.body).toContain("/descargas/abc123");
    expect(mail.htmlBody).toContain("/descargas/abc123");
  });

  it("con la selfie subida y las fotos todavía en búsqueda, también", async () => {
    m.order.mockResolvedValue(canje({ growingPackFace: { albumPackId: "print-gift" } }));
    await queueOrderConfirmationEmail(10612);
    const mail = m.queue.mock.calls[0][0];
    expect(mail.body).toContain("/descargas/abc123");
    expect(mail.body).toContain("Las estamos buscando");
  });

  it("sin regalo sigue sin enlace", async () => {
    m.order.mockResolvedValue(canje());
    await queueOrderConfirmationEmail(10612);
    expect(m.queue.mock.calls[0][0].body).not.toContain("/descargas/");
  });
});

describe("pantalla final del canje", () => {
  const pedido = (extra: Record<string, unknown>) => ({
    origin: "PACK_REDEMPTION",
    createdAt: new Date(),
    isTest: true,
    items: [{ productType: "PRINT" }],
    _count: { addedPhotos: 0 },
    growingPackFace: null,
    buyerName: null,
    ...extra,
  });

  it("muestra el enlace si subió la selfie", async () => {
    m.order.mockResolvedValue(pedido({ growingPackFace: { id: 7 } }));
    const r = await completePreventaRedemption(1, 2, "https://x.test");
    expect(r.downloadUrl).toContain("abc123");
  });

  it("sólo impresas y sin regalo: sin enlace", async () => {
    m.order.mockResolvedValue(pedido({}));
    expect((await completePreventaRedemption(1, 2, "https://x.test")).downloadUrl).toBeNull();
  });
});
