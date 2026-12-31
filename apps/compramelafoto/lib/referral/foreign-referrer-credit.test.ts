import { test } from "node:test";
import assert from "node:assert/strict";
import {
  arsWholeToUsdCents,
  creditForeignReferrerFromArs,
  referralCreditRef,
  referrerGetsUsdCredit,
  type ForeignReferrerCreditDeps,
} from "./foreign-referrer-credit";

function deps(over: { rate?: string | null; exists?: boolean } = {}) {
  const calls: Array<Parameters<ForeignReferrerCreditDeps["addCredit"]>[0]> = [];
  const d: ForeignReferrerCreditDeps = {
    latestArsRate: async () => (over.rate === null ? null : { unitsPerUsdBuy: over.rate ?? "1450" }),
    addCredit: async (m) => {
      calls.push(m);
      return !over.exists;
    },
    now: () => new Date("2026-12-11T12:00:00Z"),
  };
  return { d, calls };
}

test("solo quien vive fuera de Argentina recibe dólares", () => {
  assert.equal(referrerGetsUsdCredit("MX"), true);
  assert.equal(referrerGetsUsdCredit("AR"), false);
  assert.equal(referrerGetsUsdCredit(null), false);
  assert.equal(referrerGetsUsdCredit(""), false);
});

test("pesos a centavos de dólar, para abajo", () => {
  assert.equal(arsWholeToUsdCents(2900, 1450), 200);
  assert.equal(arsWholeToUsdCents(2901, 1450), 200);
  assert.equal(arsWholeToUsdCents(10, 1450), 0);
  assert.equal(arsWholeToUsdCents(100, 0), 0);
});

test("acredita la mitad que le toca, pasada a dólares, una vez por venta", async () => {
  const { d, calls } = deps();
  const res = await creditForeignReferrerFromArs(
    { referrerUserId: 30, saleRef: "ALBUM_ORDER:55", referralAmountArs: 2900 },
    d,
  );
  assert.deepEqual(res, { status: "CREATED", amountUsdCents: 200 });
  const m = calls[0]!;
  assert.equal(m.userId, 30);
  assert.equal(m.type, "REFERRAL");
  assert.equal(m.bucket, "EARNED");
  assert.equal(m.externalRef, referralCreditRef("ALBUM_ORDER:55"));
  assert.equal(m.localCurrency, "ARS");
  assert.equal(m.localAmount, 2900);
  assert.equal(m.expiresAt.toISOString().slice(0, 10), "2027-12-11");
});

test("si ya estaba acreditado, no repite", async () => {
  const { d } = deps({ exists: true });
  const res = await creditForeignReferrerFromArs({ referrerUserId: 30, saleRef: "PRINT_ORDER:9", referralAmountArs: 2900 }, d);
  assert.deepEqual(res, { status: "ALREADY" });
});

test("montos que no llegan a un centavo no se acreditan", async () => {
  const { d, calls } = deps();
  const res = await creditForeignReferrerFromArs({ referrerUserId: 30, saleRef: "ALBUM_ORDER:1", referralAmountArs: 5 }, d);
  assert.deepEqual(res, { status: "ZERO" });
  assert.equal(calls.length, 0);
});

test("sin cotización avisa con error (no acredita en pesos por error)", async () => {
  const { d } = deps({ rate: null });
  await assert.rejects(
    creditForeignReferrerFromArs({ referrerUserId: 30, saleRef: "ALBUM_ORDER:1", referralAmountArs: 2900 }, d),
  );
});
