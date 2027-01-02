import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Motor de cobro real con los datos de Playa: cuánto paga el cliente según la edad de cada foto. */
const SUBIDA = new Date("2027-01-05T15:00:00Z");
const db = vi.hoisted(() => ({ album: {} as Record<string, unknown>, ajustes: null as unknown }));
vi.mock("@/lib/prisma", async () => ({
  ...(await vi.importActual<typeof import("@prisma/client")>("@prisma/client")),
  prisma: {
    album: { findUnique: async () => db.album },
    user: {
      findUnique: async () => ({ platformCommissionPercentOverride: 15, defaultDigitalPhotoPrice: 5000 }),
      findMany: async () => [],
    },
    photographerSalesSettings: { findUnique: async () => db.ajustes },
  },
}));
vi.mock("@/lib/services/settingsService", () => ({ getAppConfig: async () => ({ minDigitalPhotoPrice: 5000 }) }));
vi.mock("@/lib/services/commissionService", () => ({ resolvePlatformCommissionPercent: async () => 15 }));
vi.mock("@/lib/pricing/photographer-pricing", () => ({
  getPhotographerPricing: async () => ({ products: [], basePrices: [] }),
}));
vi.mock("@/lib/pricing/print-pricing", () => ({ getPlatformFeePercent: async () => 15, computePrintPricing: vi.fn() }));
vi.mock("@/lib/pricing/checkout-fee-shadow", () => ({ scheduleCheckoutFeeShadowCompare: vi.fn() }));

import { computeCheckoutTotals } from "@/lib/pricing/pricing-engine";

const cobrar = (ids: number[], albumId = 1806) =>
  computeCheckoutTotals({
    flow: "ALBUM_ORDER",
    albumId,
    items: ids.map((id) => ({ fileKey: `photo:${id}`, tipo: "digital" as const, quantity: 1 })),
  }).then((t) => ({
    total: t.displayTotalCents,
    recargo: Number(t.snapshot.extensionSurchargeCents),
    fotografo: t.displayTotalCents - t.marketplaceFeeCents,
  }));

describe("cobro con tope de días por foto", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    db.ajustes = null;
    db.album = {
      id: 1806, userId: 943, eventId: null, selectedLabId: null, digitalPhotoPriceCents: 8261,
      firstPhotoDate: new Date("2027-03-01T03:00:00Z"), createdAt: new Date("2026-12-05T12:00:00Z"),
      expirationExtensionDays: 0, agencyAlbum: { id: "a" }, selectedLab: null,
      user: { id: 943, profitMarginPercent: 0, defaultDigitalPhotoPrice: 5000 },
      photos: [
        { id: 1, originalKey: "a", userId: 943, createdAt: SUBIDA },
        { id: 2, originalKey: "b", userId: 943, createdAt: new Date("2027-01-12T15:00:00Z") },
      ],
    };
  });
  afterEach(() => vi.useRealTimers());

  it("en plazo se paga el precio de siempre", async () => {
    vi.setSystemTime(new Date("2027-01-12T14:00:00Z"));
    expect(await cobrar([1])).toEqual({ total: 9500, recargo: 0, fotografo: 8261 });
  });

  it("vencida suma 15 %, y el fotógrafo cobra lo mismo", async () => {
    vi.setSystemTime(new Date("2027-01-13T12:00:00Z"));
    expect(await cobrar([1])).toEqual({ total: 10925, recargo: 1425, fotografo: 8261 });
  });

  it("la segunda extensión suma 30 %", async () => {
    vi.setSystemTime(new Date("2027-02-12T12:00:00Z"));
    expect(await cobrar([1])).toEqual({ total: 12350, recargo: 2850, fotografo: 8261 });
  });

  it("en una compra mezclada el recargo va sólo a la foto vencida", async () => {
    vi.setSystemTime(new Date("2027-01-13T12:00:00Z"));
    const r = await cobrar([1, 2]);
    expect([r.total, r.recargo]).toEqual([20425, 1425]);
  });

  it("respeta el precio fijo de extensión del fotógrafo", async () => {
    db.ajustes = { storageExtendPricingJson: { price: 2000 } };
    vi.setSystemTime(new Date("2027-01-13T12:00:00Z"));
    expect((await cobrar([1])).recargo).toBe(2000);
  });

  it("los demás álbumes siguen igual", async () => {
    db.album.id = 1710;
    vi.setSystemTime(new Date("2027-02-12T12:00:00Z"));
    expect((await cobrar([1], 1710)).recargo).toBe(0);
  });
});
