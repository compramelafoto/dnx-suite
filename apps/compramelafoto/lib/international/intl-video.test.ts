import { test } from "node:test";
import assert from "node:assert/strict";
import {
  intlVideoClientPriceStored,
  intlVideoPublicPrice,
  parseIntlCheckoutVideoIds,
  quoteIntlVideoCart,
  videoPriceToStored,
} from "./intl-video";
import { computeIntlDigitalTotals, computeIntlTotalsFromSubtotal } from "./intl-order";

const future = new Date("2030-01-01T00:00:00Z");
const now = new Date("2026-12-10T12:00:00Z");
const video = (over: Partial<Parameters<typeof quoteIntlVideoCart>[0][number]> = {}) => ({
  id: 1,
  title: "Reel",
  priceCents: 25_000, // 250 MXN
  sellEnabled: true,
  isRemoved: false,
  processingStatus: "READY",
  expiresAt: future,
  ...over,
});

test("convierte el precio del video a la unidad del pedido según la moneda", () => {
  assert.equal(videoPriceToStored(25_000, "MXN"), 25_000); // 250,00 MXN en centavos
  assert.equal(videoPriceToStored(500_000, "CLP"), 5_000); // 5.000 CLP, enteros
  assert.equal(videoPriceToStored(5_000_050, "COP"), 5_000_100); // COP sin decimales: redondea a la unidad
  assert.equal(videoPriceToStored(2_550, "BRL"), 2_550); // R$ 25,50
  assert.equal(videoPriceToStored(0, "MXN"), 0);
  assert.equal(videoPriceToStored(-5, "MXN"), 0);
});

test("el cliente paga el precio del video + 15 %", () => {
  assert.equal(intlVideoClientPriceStored(25_000, "MXN"), 28_750); // 250 → 287,50
  assert.equal(intlVideoClientPriceStored(500_000, "CLP"), 5_750);
  assert.equal(intlVideoClientPriceStored(0, "MXN"), 0);
});

test("precio público: con comisión, en la moneda del álbum, y nada si no está a la venta", () => {
  const p = intlVideoPublicPrice({ priceCents: 25_000, sellEnabled: true }, "MXN");
  assert.equal(p.purchasable, true);
  assert.equal(p.priceArs, 28_750);
  assert.match(p.priceLabel ?? "", /287,50/);
  assert.deepEqual(intlVideoPublicPrice({ priceCents: 25_000, sellEnabled: false }, "MXN"), {
    priceArs: null,
    priceLabel: null,
    purchasable: false,
  });
  assert.equal(intlVideoPublicPrice({ priceCents: 0, sellEnabled: true }, "MXN").purchasable, false);
});

test("cotiza el carrito: separa lo cobrable, no repite videos y suma el precio del fotógrafo", () => {
  const q = quoteIntlVideoCart(
    [
      video({ id: 1 }),
      video({ id: 1 }),
      video({ id: 2, priceCents: 10_000 }),
      video({ id: 3, sellEnabled: false }),
      video({ id: 4, priceCents: 0 }),
      video({ id: 5, processingStatus: "PROCESSING" }),
    ],
    "MXN",
    now,
  );
  assert.deepEqual(q.items.map((i) => i.videoId), [1, 2]);
  assert.equal(q.subtotalStored, 35_000);
  assert.deepEqual(
    q.rejected.map((r) => r.videoId),
    [3, 4, 5],
  );
  assert.equal(q.rejected.find((r) => r.videoId === 4)?.reason, "no tiene precio configurado");
});

test("fotos y videos juntos: la comisión sale del subtotal de todo el pedido", () => {
  const fotos = computeIntlDigitalTotals({ unitPriceStored: 10_000, photoCount: 2, currency: "MXN" });
  const total = computeIntlTotalsFromSubtotal(fotos.subtotalStored + 25_000, "MXN");
  assert.deepEqual(total, { subtotalStored: 45_000, commissionStored: 6_750, totalStored: 51_750 });
});

test("la cuenta de fotos sola no cambia", () => {
  assert.deepEqual(computeIntlDigitalTotals({ unitPriceStored: 999, photoCount: 3, currency: "MXN" }), {
    subtotalStored: 2997,
    commissionStored: 450,
    totalStored: 3447,
  });
});

test("lee los ids de videos de la URL sin repetidos", () => {
  assert.deepEqual(parseIntlCheckoutVideoIds("3, 4,3,x,-1,0"), [3, 4]);
  assert.deepEqual(parseIntlCheckoutVideoIds(null), []);
});
