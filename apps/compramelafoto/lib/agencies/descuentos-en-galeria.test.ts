import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/services/settingsService", () => ({ getAppConfig: async () => ({ minDigitalPhotoPrice: 0 }) }));

import { loadGalleryPricingSnapshot, type AlbumRowForGalleryPricing } from "@/lib/pricing/load-gallery-pricing-snapshot";
import { TERMS_VERSION } from "@/lib/terms/photographerTerms";

const prisma = {
  user: { findMany: vi.fn().mockResolvedValue([{ id: 1, defaultDigitalPhotoPrice: 5000 }, { id: 2, defaultDigitalPhotoPrice: 3000 }]) },
} as unknown as Parameters<typeof loadGalleryPricingSnapshot>[0];

const album = {
  userId: 1, esAlbumDeAgencia: true, ventaConRecargo: false, eventId: null, enableDigitalPhotos: true, enablePrintedPhotos: false,
  digitalPhotoPriceCents: 8261, digitalDiscount5Plus: 18.95, digitalDiscount10Plus: 37.9,
  digitalDiscount20Plus: 52.63, digitalDiscount30Plus: 63.16,
  termsAcceptedAt: new Date("2026-12-05"), termsVersion: TERMS_VERSION, user: { defaultDigitalPhotoPrice: 5000 },
  photos: [
    { id: 10, userId: 1, sellDigital: true, sellPrint: true },
    { id: 11, userId: 2, sellDigital: true, sellPrint: true },
    { id: 12, userId: 1, sellDigital: false, sellPrint: true },
  ],
} as unknown as AlbumRowForGalleryPricing;

describe("descuentos en la galería de una agencia", () => {
  it("se muestran con fotos de varios autores y una foto fuera de la venta digital", async () => {
    const r = await loadGalleryPricingSnapshot(prisma, album, 15);
    expect(r).toMatchObject({ kind: "DIGITAL_UNIFORM", showBand: true, digitalUnitPriceArs: 9500 });
    expect(r.kind === "DIGITAL_UNIFORM" && r.discountLabel).toContain("30+ fotos: 63% OFF");
  });
  it("sin términos aceptados sigue sin mostrar precios", async () => {
    expect((await loadGalleryPricingSnapshot(prisma, { ...album, termsAcceptedAt: null }, 15)).showBand).toBe(false);
  });
});

describe("descuentos en la galería de cualquier fotógrafo", () => {
  const propio = {
    ...album, esAlbumDeAgencia: false,
    photos: [{ id: 10, userId: 1, sellDigital: true, sellPrint: true }, { id: 11, userId: 1, sellDigital: true, sellPrint: true }],
  } as AlbumRowForGalleryPricing;
  it("se muestran el precio y los descuentos", async () => {
    const r = await loadGalleryPricingSnapshot(prisma, propio, 15);
    expect(r).toMatchObject({ kind: "DIGITAL_UNIFORM", showBand: true, digitalUnitPriceArs: 9500 });
    expect(r.kind === "DIGITAL_UNIFORM" && r.discountLabel).toContain("30+ fotos: 63% OFF");
  });
  it("sin términos o con recargo por plazo extendido no se muestra el precio", async () => {
    expect((await loadGalleryPricingSnapshot(prisma, { ...propio, termsAcceptedAt: null }, 15)).showBand).toBe(false);
    expect((await loadGalleryPricingSnapshot(prisma, { ...propio, ventaConRecargo: true }, 15)).showBand).toBe(false);
  });
});

describe("cuánto sale cada foto en cada escalón", () => {
  it("muestra los mismos montos que cobra la compra", async () => {
    const r = await loadGalleryPricingSnapshot(prisma, album, 15);
    expect(r.kind === "DIGITAL_UNIFORM" && r.tierPrices?.map((t) => [t.minQuantity, t.unitPriceArs])).toEqual([
      [5, 7700], [10, 5899], [20, 4500], [30, 3499],
    ]);
  });
  it("un escalón sin descuento no aparece", async () => {
    const r = await loadGalleryPricingSnapshot(prisma, { ...album, digitalDiscount10Plus: null, digitalDiscount30Plus: 0 }, 15);
    expect(r.kind === "DIGITAL_UNIFORM" && r.tierPrices?.map((t) => t.minQuantity)).toEqual([5, 20]);
  });
});
