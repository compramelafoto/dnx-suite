import { test } from "node:test";
import assert from "node:assert/strict";
import {
  intlLineFromCheckoutItem,
  intlPrintProductLabel,
  intlPrintProductsForAlbum,
  priceIntlLines,
  productPriceToStored,
  type IntlPrintProductRow,
} from "./intl-print";

const row = (over: Partial<IntlPrintProductRow> = {}): IntlPrintProductRow => ({
  id: 1,
  name: "Foto 10x15",
  size: "10x15",
  acabado: "BRILLO",
  retailPrice: 60,
  currency: "MXN",
  isActive: true,
  albumId: null,
  ...over,
});

test("el precio del producto pasa a la unidad del pedido según la moneda", () => {
  assert.equal(productPriceToStored(60, "MXN"), 6000);
  assert.equal(productPriceToStored(3000, "CLP"), 3000);
  assert.equal(productPriceToStored(8000, "COP"), 800000);
  assert.equal(productPriceToStored(0, "MXN"), 0);
});

test("ofrece sólo productos activos, con precio y en la moneda del álbum", () => {
  const list = intlPrintProductsForAlbum(
    [
      row({ id: 1 }),
      row({ id: 2, currency: "ARS" }),
      row({ id: 3, isActive: false }),
      row({ id: 4, retailPrice: 0 }),
      row({ id: 5, albumId: 99 }),
    ],
    10,
    "MXN",
  );
  assert.deepEqual(list.map((p) => p.id), [1]);
  assert.equal(list[0].unitStored, 6000);
});

test("si el álbum tiene productos propios, ofrece sólo esos", () => {
  const list = intlPrintProductsForAlbum([row({ id: 1 }), row({ id: 2, albumId: 10 })], 10, "MXN");
  assert.deepEqual(list.map((p) => p.id), [2]);
});

const products = intlPrintProductsForAlbum([row({ id: 1 }), row({ id: 2, name: "Foto 13x18", size: "13x18", retailPrice: 90 })], 10, "MXN");
const opts = { digitalUnitStored: 10000, digitalEnabled: true, printEnabled: true, products };

test("cobra digitales e impresas: misma foto en digital y en dos tamaños", () => {
  const r = priceIntlLines(
    [
      { photoId: 7, kind: "digital" },
      { photoId: 7, kind: "digital" },
      { photoId: 7, kind: "print", productId: 1, quantity: 2 },
      { photoId: 7, kind: "print", productId: 2, quantity: 1 },
    ],
    opts,
  );
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.lines.length, 3);
  assert.equal(r.subtotalStored, 10000 + 2 * 6000 + 9000);
});

test("rechaza tamaños que no son del álbum, cantidades fuera de rango y lo que el álbum no vende", () => {
  assert.equal(priceIntlLines([{ photoId: 7, kind: "print", productId: 99, quantity: 1 }], opts).ok, false);
  assert.equal(priceIntlLines([{ photoId: 7, kind: "print", productId: 1, quantity: 0 }], opts).ok, false);
  assert.equal(priceIntlLines([{ photoId: 7, kind: "print", productId: 1, quantity: 51 }], opts).ok, false);
  assert.equal(priceIntlLines([{ photoId: 7, kind: "print", productId: 1, quantity: 1 }], { ...opts, printEnabled: false }).ok, false);
  assert.equal(priceIntlLines([{ photoId: 7, kind: "digital" }], { ...opts, digitalEnabled: false }).ok, false);
  assert.equal(priceIntlLines([{ photoId: 7, kind: "digital" }], { ...opts, digitalUnitStored: null }).ok, false);
});

test("pedido sólo de impresas: no hace falta precio digital", () => {
  const r = priceIntlLines([{ photoId: 7, kind: "print", productId: 1, quantity: 3 }], { ...opts, digitalUnitStored: null });
  assert.equal(r.ok, true);
});

test("lee el ítem del checkout", () => {
  assert.deepEqual(intlLineFromCheckoutItem(7, { tipo: "digital" }), { photoId: 7, kind: "digital" });
  assert.deepEqual(intlLineFromCheckoutItem(7, { tipo: "impresa", productId: "2", quantity: 3 }), {
    photoId: 7,
    kind: "print",
    productId: 2,
    quantity: 3,
  });
  assert.equal(intlLineFromCheckoutItem(7, { tipo: "impresa" }), null);
  assert.equal(intlLineFromCheckoutItem(7, { tipo: "digital", includedWithPrint: true }), null);
});

test("nombre del producto para el cliente", () => {
  assert.equal(intlPrintProductLabel({ name: "Foto 10x15", size: "10x15", acabado: "MATE" }), "Foto 10x15 · Mate");
  assert.equal(intlPrintProductLabel({ name: "Ampliación", size: "20x30", acabado: null }), "Ampliación · 20x30");
});
