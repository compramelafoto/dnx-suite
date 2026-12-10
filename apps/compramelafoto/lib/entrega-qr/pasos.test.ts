import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { pasoDeComun, pasoDeEscolar } from "./pasos";

describe("pasoDeComun", () => {
  it("mapea el estado del pedido espejo", () => {
    assert.equal(pasoDeComun("CREATED"), "PREPARACION");
    assert.equal(pasoDeComun("IN_PRODUCTION"), "EN_LABORATORIO");
    assert.equal(pasoDeComun("READY"), "EN_LABORATORIO");
    assert.equal(pasoDeComun("SHIPPED"), "EN_LABORATORIO");
    assert.equal(pasoDeComun("READY_TO_PICKUP"), "PARA_ENTREGAR");
    assert.equal(pasoDeComun("DELIVERED"), "ENTREGADO");
    assert.equal(pasoDeComun("RETIRED"), "ENTREGADO");
    assert.equal(pasoDeComun("CANCELED"), "CANCELADO");
  });
  it("un estado desconocido cuenta como preparación", () => {
    assert.equal(pasoDeComun("OTRO"), "PREPARACION");
  });
});

describe("pasoDeEscolar", () => {
  it("mapea los pasos del embudo escolar", () => {
    assert.equal(pasoDeEscolar("POR_CANJEAR"), "PREPARACION");
    assert.equal(pasoDeEscolar("REVISAR_DISENO"), "PREPARACION");
    assert.equal(pasoDeEscolar("CAMBIOS_PEDIDOS"), "PREPARACION");
    assert.equal(pasoDeEscolar("PARA_IMPRIMIR"), "PARA_IMPRIMIR");
    assert.equal(pasoDeEscolar("EN_IMPRENTA"), "EN_LABORATORIO");
    assert.equal(pasoDeEscolar("PARA_ENTREGAR"), "PARA_ENTREGAR");
    assert.equal(pasoDeEscolar("ENTREGADO"), "ENTREGADO");
    assert.equal(pasoDeEscolar("CANCELADO"), "CANCELADO");
  });
  it("el pago pendiente cuenta como preparación", () => {
    assert.equal(pasoDeEscolar("PAGO_PENDIENTE"), "PREPARACION");
  });
});
