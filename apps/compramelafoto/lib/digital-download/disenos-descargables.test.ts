import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { disenoSeDescargaEnElCentro } from "./disenos-descargables";

const comun = { redeemsOrderId: null, organizerSchoolId: null, album: { schoolId: null, mode: "SIMPLE" } };

describe("disenoSeDescargaEnElCentro", () => {
  it("el diseño propio de un pedido común se sigue descargando", () => {
    assert.equal(disenoSeDescargaEnElCentro({ orderItemId: null, order: comun }), true);
  });
  it("pack de galería pagado por combo en álbum no escolar: se descarga", () => {
    // El pedido es PREPAID_PACK pero no canjea un combo escolar ni es de un colegio.
    assert.equal(disenoSeDescargaEnElCentro({ orderItemId: null, order: comun }), true);
  });
  it("compra directa escolar (álbum de un colegio, pedido común): no se descarga", () => {
    assert.equal(disenoSeDescargaEnElCentro({ orderItemId: null, order: { ...comun, album: { schoolId: 4, mode: "SIMPLE" } } }), false);
  });
  it("álbum en modo escolar sin colegio vinculado: no se descarga", () => {
    assert.equal(disenoSeDescargaEnElCentro({ orderItemId: null, order: { ...comun, album: { schoolId: null, mode: "SCHOOL" } } }), false);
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
