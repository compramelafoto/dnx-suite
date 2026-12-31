import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canAffordService,
  computeBalance,
  CreditCurrencyMismatchError,
  planExpirations,
  walletCurrencyFor,
  type CreditMovementLike,
} from "./ledger";
import { computeWallet } from "../international/wallet";

const d = (s: string) => new Date(`${s}T12:00:00Z`);
const mv = (p: Partial<CreditMovementLike> & { amountMinor: number; type: string }): CreditMovementLike => ({
  currency: "USD",
  bucket: "PURCHASED",
  expiresAt: null,
  createdAt: d("2026-12-01"),
  note: null,
  ...p,
});

test("moneda: Argentina o sin país en pesos, el resto en dólares", () => {
  assert.equal(walletCurrencyFor("AR"), "ARS");
  assert.equal(walletCurrencyFor("ar"), "ARS");
  assert.equal(walletCurrencyFor(null), "ARS");
  assert.equal(walletCurrencyFor(""), "ARS");
  assert.equal(walletCurrencyFor("MX"), "USD");
  assert.equal(walletCurrencyFor("ES"), "USD");
});

test("con los movimientos del piloto da el mismo saldo y deuda que computeWallet", () => {
  const pilot = [
    { type: "ADVANCE", amountUsdCents: 2500, note: null },
    { type: "COMMISSION", amountUsdCents: -272, note: null },
    { type: "COMMISSION", amountUsdCents: -1800, note: null },
    { type: "TOPUP", amountUsdCents: 1000, note: JSON.stringify({ paidUsdCents: 3500 }) },
    { type: "ADVANCE_REPAID", amountUsdCents: 0, note: JSON.stringify({ repaidUsdCents: 2500 }) },
    { type: "ADJUSTMENT", amountUsdCents: -50, note: "corrección" },
  ];
  const old = computeWallet(pilot.map((m) => ({ ...m, createdAt: d("2026-12-01") })));
  const now = computeBalance(
    pilot.map((m) =>
      mv({ type: m.type === "TOPUP" ? "PURCHASE" : m.type, amountMinor: m.amountUsdCents, note: m.note }),
    ),
    "USD",
  );
  assert.equal(now.balanceMinor, old.balanceUsdCents);
  assert.equal(now.advanceDebtMinor, old.advanceDebtUsdCents);
});

test("los consumos salen primero de los ganados y después de los comprados", () => {
  const b = computeBalance(
    [
      mv({ type: "PURCHASE", amountMinor: 1000 }),
      mv({ type: "REFERRAL", bucket: "EARNED", amountMinor: 300, expiresAt: d("2027-12-01") }),
      mv({ type: "SERVICE", amountMinor: -500 }),
    ],
    "USD",
  );
  assert.equal(b.balanceMinor, 800);
  assert.equal(b.earnedMinor, 0);
  assert.equal(b.purchasedMinor, 800);
});

test("no mezcla monedas", () => {
  assert.throws(
    () => computeBalance([mv({ type: "PURCHASE", amountMinor: 100, currency: "ARS" })], "USD"),
    CreditCurrencyMismatchError,
  );
});

test("vencimientos: sólo lo ganado, vencido y sin usar; lo que vence antes se usa primero", () => {
  const movements = [
    mv({ id: "a", type: "BONUS", bucket: "EARNED", amountMinor: 500, expiresAt: d("2026-12-03") }),
    mv({ id: "b", type: "REFERRAL", bucket: "EARNED", amountMinor: 400, expiresAt: d("2027-06-01") }),
    mv({ type: "PURCHASE", amountMinor: 1000 }),
    mv({ type: "SERVICE", amountMinor: -200 }),
  ];
  assert.deepEqual(planExpirations(movements, d("2026-12-04")), [{ lotId: "a", amountMinor: -300 }]);
  assert.deepEqual(planExpirations(movements, d("2026-12-02")), []);
  // Ya registrado el vencimiento, no se vuelve a vencer.
  const after = [...movements, mv({ type: "EXPIRATION", bucket: "EARNED", amountMinor: -300 })];
  assert.deepEqual(planExpirations(after, d("2026-12-04")), []);
});

test("los servicios no se pagan con el adelanto prestado", () => {
  const withAdvance = computeBalance([mv({ type: "ADVANCE", amountMinor: 2500 })], "USD");
  assert.equal(canAffordService(withAdvance, 100), false);
  const bought = computeBalance(
    [mv({ type: "ADVANCE", amountMinor: 2500 }), mv({ type: "PURCHASE", amountMinor: 1000 })],
    "USD",
  );
  assert.equal(canAffordService(bought, 1000), true);
  assert.equal(canAffordService(bought, 1001), false);
  assert.equal(canAffordService(bought, 0), false);
});
