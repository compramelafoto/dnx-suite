import { describe, expect, it } from "vitest";
import { debeEmpezarPorLosProductos } from "@/lib/compra-directa/empezar-por-productos";
import { resolveClientDigitalDownloadLinks } from "@/lib/digital-download/download-center-rollout";
import { buildCustomerWhatsappUrl } from "@/components/fotografo/orders/photographer-order-contact";
import { buildGalleryPricingSnapshot, type GalleryPricingAlbumInput } from "@/lib/pricing/gallery-pricing-snapshot";
import { TERMS_VERSION } from "@/lib/terms/photographerTerms";

describe("álbum de agencia", () => {
  it("no empieza por la pantalla con precios; un álbum común sí", () => {
    const base = {
      hiddenPhotosEnabled: true, initialHasGrant: false, photographerBypassGrant: false,
      singlesPurchaseReady: true, isAccessBlocked: false, intl: false, esAlbumDeAgencia: false, searchParams: {},
    };
    expect(debeEmpezarPorLosProductos(base)).toBe(true);
    expect(debeEmpezarPorLosProductos({ ...base, esAlbumDeAgencia: true })).toBe(false);
  });

  it("galería: fotos del dueño y del equipo tienen un solo precio, y se muestran los descuentos", () => {
    const album = {
      userId: 1, enableDigitalPhotos: true, enablePrintedPhotos: false, digitalPhotoPriceCents: 8261,
      digitalDiscount5Plus: 18.95, checkoutDigitalFeePercent: 15, platformMinDigitalPriceArs: 0,
      ownerDefaultDigitalPriceArs: 5000, event: null, eventId: null,
      termsAcceptedAt: new Date("2026-12-01"), termsVersion: TERMS_VERSION,
      uploaderDefaultDigitalPriceArsByUserId: { 1: 5000, 2: 3000 },
    } as unknown as GalleryPricingAlbumInput;
    const fotos = [{ id: 10, userId: 1 }, { id: 11, userId: 2 }];
    const conAgencia = buildGalleryPricingSnapshot({ ...album, esAlbumDeAgencia: true }, fotos);
    expect(conAgencia).toMatchObject({ kind: "DIGITAL_UNIFORM", showBand: true, digitalUnitPriceArs: 9500 });
    expect(buildGalleryPricingSnapshot(album, fotos).showBand).toBe(false);
  });

  it("panel del fotógrafo: el centro de descargas también sirve para pedidos viejos", () => {
    const p = { orderId: 1, orderCreatedAt: new Date("2020-01-01"), accessToken: "abc", baseUrl: "https://x.test", context: "t" };
    expect(resolveClientDigitalDownloadLinks(p).downloadCenterUrl).toBeNull();
    expect(resolveClientDigitalDownloadLinks({ ...p, siempreCentro: true }).downloadCenterUrl).toContain("/descargas/abc");
  });

  it("WhatsApp: la agencia agradece y firma sin ofrecer servicios; los demás siguen igual", () => {
    const agencia = decodeURIComponent(buildCustomerWhatsappUrl("2235551234", "Ana", "@x", "Fotoshow Estudio") ?? "");
    expect(agencia).toContain("Gracias por elegir nuestras fotos");
    expect(agencia).toContain("Fotoshow Estudio");
    expect(agencia).not.toContain("me dedico a la fotografía");
    expect(decodeURIComponent(buildCustomerWhatsappUrl("2235551234", "Ana", "@x") ?? "")).toContain("me dedico a la fotografía");
  });
});
