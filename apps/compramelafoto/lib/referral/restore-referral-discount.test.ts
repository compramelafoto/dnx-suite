import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { planReferralDiscountRestore, splitSourceRef } from "./restore-referral-discount";

const row = { id: 9, saleRef: "ALBUM_ORDER:5", referralAmountCents: 300, reversedAt: null };
const pending = { id: 4, appliedAt: null, paidOutAt: null, reversedAt: null };
const ahora = new Date();

describe("splitSourceRef", () => {
  it("reconoce la parte usada de una ganancia partida", () => {
    assert.equal(splitSourceRef("ALBUM_ORDER:5#aplicado:ALBUM_ORDER:77", "ALBUM_ORDER", 77), "ALBUM_ORDER:5");
    assert.equal(splitSourceRef("EARNING:12#aplicado:PRINT_ORDER:3", "PRINT_ORDER", 3), "EARNING:12");
  });
  it("una ganancia entera o de otro pedido no es partida", () => {
    assert.equal(splitSourceRef("ALBUM_ORDER:5", "ALBUM_ORDER", 77), null);
    assert.equal(splitSourceRef("ALBUM_ORDER:5#aplicado:ALBUM_ORDER:78", "ALBUM_ORDER", 77), null);
    assert.equal(splitSourceRef(null, "ALBUM_ORDER", 77), null);
  });
});

describe("planReferralDiscountRestore", () => {
  it("una ganancia usada entera vuelve a quedar disponible", () => {
    assert.deepEqual(planReferralDiscountRestore(row, false, null), { kind: "restore", id: 9 });
  });
  it("si su propia venta también se devolvió, no se toca", () => {
    assert.deepEqual(planReferralDiscountRestore({ ...row, reversedAt: ahora }, false, null), { kind: "skip", id: 9 });
  });
  it("la parte usada se vuelve a juntar con el resto pendiente", () => {
    assert.deepEqual(planReferralDiscountRestore(row, true, pending), {
      kind: "merge",
      id: 9,
      intoId: 4,
      amountCents: 300,
    });
  });
  it("si la ganancia de origen se anuló, la parte usada tampoco vuelve", () => {
    assert.deepEqual(planReferralDiscountRestore(row, true, { ...pending, reversedAt: ahora }), { kind: "void", id: 9 });
  });
  it("si el resto ya se usó o se cobró, la parte vuelve sola", () => {
    assert.deepEqual(planReferralDiscountRestore(row, true, { ...pending, appliedAt: ahora }), { kind: "restore", id: 9 });
    assert.deepEqual(planReferralDiscountRestore(row, true, { ...pending, paidOutAt: ahora }), { kind: "restore", id: 9 });
    assert.deepEqual(planReferralDiscountRestore(row, true, null), { kind: "restore", id: 9 });
  });
});
