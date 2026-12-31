import { test } from "node:test";
import assert from "node:assert/strict";
import { creditDataFromPilot, toPilotMovement, type PilotMovement } from "./pilot-compat";
import { computeBalance } from "./ledger";
import { computeWallet } from "../international/wallet";

const base: PilotMovement = {
  id: "abc",
  userId: 1087,
  type: "ADVANCE",
  amountUsdCents: 2500,
  orderId: null,
  externalRef: "advance:mp:123",
  localCurrency: null,
  localAmount: null,
  fxUnitsPerUsd: null,
  fxRateId: null,
  note: null,
  createdByUserId: null,
  createdAt: new Date("2026-11-20T12:00:00Z"),
};

test("la copia conserva la referencia externa y traduce TOPUP a PURCHASE", () => {
  const a = creditDataFromPilot(base);
  assert.equal(a.externalRef, "advance:mp:123");
  assert.equal(a.currency, "USD");
  const t = creditDataFromPilot({ ...base, type: "TOPUP", externalRef: null, id: "x1" });
  assert.equal(t.type, "PURCHASE");
  assert.equal(t.externalRef, "intl:x1");
});

test("ida y vuelta: el piloto ve los mismos movimientos y el mismo saldo", () => {
  const olds: PilotMovement[] = [
    base,
    { ...base, id: "c", type: "COMMISSION", amountUsdCents: -300, orderId: 9, externalRef: null },
    { ...base, id: "t", type: "TOPUP", amountUsdCents: 1000, externalRef: "CAP1", note: '{"paidUsdCents":3500}' },
    { ...base, id: "r", type: "ADVANCE_REPAID", amountUsdCents: 0, externalRef: "CAP1:advance", note: '{"repaidUsdCents":2500}' },
  ];
  const rows = olds.map((o) => ({ ...creditDataFromPilot(o), id: `n_${o.id}`, serviceRef: null }));
  const back = rows.map(toPilotMovement);
  assert.deepEqual(back.map((m) => m.type), olds.map((m) => m.type));
  const oldW = computeWallet(olds);
  const newW = computeWallet(back);
  assert.equal(newW.balanceUsdCents, oldW.balanceUsdCents);
  assert.equal(newW.advanceDebtUsdCents, oldW.advanceDebtUsdCents);
  const ledger = computeBalance(rows, "USD");
  assert.equal(ledger.balanceMinor, oldW.balanceUsdCents);
  assert.equal(ledger.advanceDebtMinor, oldW.advanceDebtUsdCents);
});
