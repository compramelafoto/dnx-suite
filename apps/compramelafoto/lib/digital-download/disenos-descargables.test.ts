import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { disenoSeDescargaEnElCentro } from "./disenos-descargables";

const comun = { checkoutPaymentSource: "MERCADO_PAGO", redeemsOrderId: null, organizerSchoolId: null };

describe("disenoSeDescargaEnElCentro", () => {
  it("el diseño propio de un pedido común se sigue descargando", () => {
    assert.equal(disenoSeDescargaEnElCentro({ orderItemId: null, order: comun }), true);
  });
  it("el librito de un canje escolar (pedido prepago) no se descarga", () => {
    assert.equal(disenoSeDescargaEnElCentro({ orderItemId: null, order: { ...comun, checkoutPaymentSource: "PREPAID_PACK" } }), false);
  });
  it("un pedido que canjea un combo no se descarga", () => {
    assert.equal(disenoSeDescargaEnElCentro({ orderItemId: null, order: { ...comun, redeemsOrderId: 5 } }), false);
  });
  it("un pedido de organizador de escuela no se descarga", () => {
    assert.equal(disenoSeDescargaEnElCentro({ orderItemId: null, order: { ...comun, organizerSchoolId: 2 } }), false);
  });
  it("el diseño de la tienda escolar (ítem de preventa) no se descarga", () => {
    assert.equal(disenoSeDescargaEnElCentro({ orderItemId: 9, order: comun }), false);
  });
  it("sin pedido que mirar no se descarga", () => {
    assert.equal(disenoSeDescargaEnElCentro({ orderItemId: null, order: null }), false);
  });
});
