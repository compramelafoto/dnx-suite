import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { commissionRefundFor, refundIntlCommission, type CommissionRefund } from "./intl-refund";

const comision = {
  userId: 1087,
  amountMinor: -412,
  localCurrency: "MXN",
  localAmount: 7500,
  fxRateId: "fx1",
  fxUnitsPerUsd: "18.2",
};

describe("commissionRefundFor", () => {
  it("devuelve en positivo lo mismo que se descontó, con los datos de la venta", () => {
    assert.deepEqual(commissionRefundFor(55, comision), {
      userId: 1087,
      currency: "USD",
      type: "COMMISSION_REFUND",
      amountMinor: 412,
      orderId: 55,
      localCurrency: "MXN",
      localAmount: 7500,
      fxRateId: "fx1",
      fxUnitsPerUsd: "18.2",
    });
  });
  it("sin comisión registrada no hay nada que devolver", () => {
    assert.equal(commissionRefundFor(55, null), null);
    assert.equal(commissionRefundFor(55, { ...comision, amountMinor: 0 }), null);
  });
});

describe("refundIntlCommission", () => {
  it("registra la devolución una sola vez", async () => {
    const guardados: CommissionRefund[] = [];
    const deps = {
      findCommission: async () => comision,
      addMovement: async (m: CommissionRefund) => {
        if (guardados.some((g) => g.orderId === m.orderId)) return false;
        guardados.push(m);
        return true;
      },
    };
    assert.deepEqual(await refundIntlCommission(55, deps), { refunded: true });
    assert.deepEqual(await refundIntlCommission(55, deps), { refunded: false });
    assert.equal(guardados.length, 1);
  });
  it("una venta en pesos (sin comisión en dólares) no hace nada", async () => {
    let llamado = false;
    const r = await refundIntlCommission(55, {
      findCommission: async () => null,
      addMovement: async () => ((llamado = true), true),
    });
    assert.deepEqual(r, { refunded: false });
    assert.equal(llamado, false);
  });
  it("si falla la base, no corta la devolución del pedido", async () => {
    const r = await refundIntlCommission(55, {
      findCommission: async () => {
        throw new Error("sin conexión");
      },
      addMovement: async () => true,
    });
    assert.deepEqual(r, { refunded: false });
  });
});
