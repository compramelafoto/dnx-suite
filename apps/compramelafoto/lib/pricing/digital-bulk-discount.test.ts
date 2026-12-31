import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildDigitalBulkDiscountBenefitsLabel,
  buildStructuredDigitalDiscounts,
  getDigitalBulkDiscountPercent,
} from "./digital-bulk-discount";
import { getDigitalDiscountPercent } from "./album-sales-calculator";

const PLAYA = { digitalDiscount5Plus: 18.95, digitalDiscount10Plus: 37.9, digitalDiscount20Plus: 52.63, digitalDiscount30Plus: 63.16 };

test("cada cantidad toma su escalón, con los bordes justos", () => {
  const esperado: Array<[number, number]> = [[0, 0], [4, 0], [5, 18.95], [9, 18.95], [10, 37.9], [19, 37.9], [20, 52.63], [29, 52.63], [30, 63.16], [200, 63.16]];
  for (const [cantidad, pct] of esperado) assert.equal(getDigitalBulkDiscountPercent(cantidad, PLAYA), pct, `${cantidad} fotos`);
});

test("sin escalón de 30, los álbumes de siempre cobran igual que antes", () => {
  const { digitalDiscount30Plus: _, ...viejo } = PLAYA;
  assert.equal(getDigitalBulkDiscountPercent(30, viejo), 52.63);
  assert.equal(getDigitalBulkDiscountPercent(100, { ...viejo, digitalDiscount30Plus: null }), 52.63);
  assert.equal(getDigitalBulkDiscountPercent(30, { ...viejo, digitalDiscount30Plus: 0 }), 52.63);
  assert.equal(buildStructuredDigitalDiscounts(viejo).length, 3);
});

test("un álbum puede tener sólo el escalón de 30", () => {
  assert.equal(getDigitalBulkDiscountPercent(29, { digitalDiscount30Plus: 40 }), 0);
  assert.equal(getDigitalBulkDiscountPercent(30, { digitalDiscount30Plus: 40 }), 40);
  assert.equal(buildDigitalBulkDiscountBenefitsLabel({ digitalDiscount30Plus: 40 }), "30+ fotos: 40% OFF");
});

test("la calculadora del panel da lo mismo que el cobro", () => {
  const texto = { d5: "18.95", d10: "37.9", d20: "52.63", d30: "63.16" };
  for (const n of [1, 5, 10, 20, 29, 30, 50]) assert.equal(getDigitalDiscountPercent(n, texto), getDigitalBulkDiscountPercent(n, PLAYA));
});

test("un porcentaje fuera de rango no cobra de menos de cero", () => {
  assert.equal(getDigitalBulkDiscountPercent(30, { digitalDiscount30Plus: 150 }), 100);
  assert.equal(getDigitalBulkDiscountPercent(30, { digitalDiscount20Plus: 10, digitalDiscount30Plus: -5 }), 10);
});
