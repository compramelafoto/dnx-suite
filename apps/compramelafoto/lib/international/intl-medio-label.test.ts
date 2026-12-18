import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { medioDeCobroLabel, medioDeVentaLabel, mediosDeCobroLabel } from "./intl-medio-label";

describe("medioDeVentaLabel", () => {
  it("nombra el medio con que se cobró la venta", () => {
    assert.equal(medioDeVentaLabel("WOMPI"), "Wompi");
    assert.equal(medioDeVentaLabel("MERCADO_PAGO"), "Mercado Pago");
  });
  it("sin dato o desconocido cae en Mercado Pago (el valor por defecto de los pedidos)", () => {
    assert.equal(medioDeVentaLabel(null), "Mercado Pago");
    assert.equal(medioDeVentaLabel(undefined), "Mercado Pago");
  });
});

describe("medioDeCobroLabel", () => {
  it("nombra cada medio conectado", () => {
    assert.equal(medioDeCobroLabel("WOMPI_OWN"), "Wompi");
    assert.equal(medioDeCobroLabel("MERCADOPAGO_OWN"), "Mercado Pago");
    assert.equal(medioDeCobroLabel("PAYPAL_OWN"), "PayPal");
  });
});

describe("mediosDeCobroLabel", () => {
  it("junta los medios activos sin repetir y en orden estable", () => {
    assert.equal(mediosDeCobroLabel(["WOMPI_OWN", "MERCADOPAGO_OWN", "WOMPI_OWN"]), "Mercado Pago + Wompi");
  });
  it("sin medios activos, un guion", () => {
    assert.equal(mediosDeCobroLabel([]), "—");
  });
});
