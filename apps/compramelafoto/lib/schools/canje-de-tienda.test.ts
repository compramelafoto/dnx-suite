import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { canjesCompletosDeTienda } from "./canje-de-tienda";

describe("canjesCompletosDeTienda", () => {
  it("con todos sus packs canjeados, el pedido sigue con el canje del primero", () => {
    const m = canjesCompletosDeTienda([
      { preCompraPaymentRef: "202", redemptionOrderId: 900 },
      { preCompraPaymentRef: "202", redemptionOrderId: 901 },
    ]);
    assert.equal(m.get("202"), 900);
  });

  it("con algún pack sin canjear, todavía tiene algo para elegir: no hay canje", () => {
    const m = canjesCompletosDeTienda([
      { preCompraPaymentRef: "202", redemptionOrderId: 900 },
      { preCompraPaymentRef: "202", redemptionOrderId: null },
    ]);
    assert.equal(m.has("202"), false);
  });

  it("separa los pedidos y no confunde espacios en la referencia", () => {
    const m = canjesCompletosDeTienda([
      { preCompraPaymentRef: " 7 ", redemptionOrderId: 70 },
      { preCompraPaymentRef: "8", redemptionOrderId: null },
    ]);
    assert.equal(m.get("7"), 70);
    assert.equal(m.has("8"), false);
  });

  it("ignora packs sin referencia", () => {
    assert.equal(canjesCompletosDeTienda([{ preCompraPaymentRef: null, redemptionOrderId: 5 }]).size, 0);
  });
});
