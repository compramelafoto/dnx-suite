import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyIntlReferralReward,
  intlReferralShareUsdCents,
  usdCentsToArsWhole,
  type IntlReferralAttribution,
  type IntlReferralDeps,
} from "./intl-referral";

function deps(over: {
  commission?: { ownerUserId: number; commissionUsdCents: number } | null;
  attribution?: IntlReferralAttribution | null;
  arsRate?: string | null;
  usdExists?: boolean;
}) {
  const calls = { usd: [] as unknown[], ars: [] as unknown[] };
  const d: IntlReferralDeps = {
    loadCommission: async () =>
      over.commission === undefined ? { ownerUserId: 10, commissionUsdCents: 301 } : over.commission,
    findAttribution: async () =>
      over.attribution === undefined
        ? { id: 5, referrerUserId: 20, referrerCountryCode: "MX", referrerHasMp: false }
        : over.attribution,
    latestArsRate: async () =>
      over.arsRate === null ? null : { unitsPerUsdBuy: over.arsRate ?? "1450", unitsPerUsdSell: over.arsRate ?? "1450" },
    addUsdCredit: async (p) => {
      calls.usd.push(p);
      return !over.usdExists;
    },
    addArsEarning: async (p) => {
      calls.ars.push(p);
      return true;
    },
    now: () => new Date("2026-12-11T12:00:00Z"),
  };
  return { d, calls };
}

test("la mitad de la comisión, redondeada para abajo", () => {
  assert.equal(intlReferralShareUsdCents(301), 150);
  assert.equal(intlReferralShareUsdCents(1), 0);
  assert.equal(intlReferralShareUsdCents(-5), 0);
});

test("dólares a pesos enteros", () => {
  assert.equal(usdCentsToArsWhole(301, 1450), 4364);
  assert.equal(usdCentsToArsWhole(100, 0), 0);
});

test("quien recomienda desde otro país recibe crédito en dólares que vence en 12 meses", async () => {
  const { d, calls } = deps({});
  const res = await applyIntlReferralReward({ orderId: 7, paymentId: "p1" }, d);
  assert.deepEqual(res, { status: "CREATED_USD", referrerUserId: 20, amountUsdCents: 150 });
  const p = calls.usd[0] as { amountUsdCents: number; expiresAt: Date; orderId: number };
  assert.equal(p.orderId, 7);
  assert.equal(p.expiresAt.toISOString().slice(0, 10), "2027-12-11");
  assert.equal(calls.ars.length, 0);
});

test("no acredita dos veces el mismo pedido", async () => {
  const { d } = deps({ usdExists: true });
  assert.deepEqual(await applyIntlReferralReward({ orderId: 7, paymentId: "p1" }, d), { status: "ALREADY" });
});

test("quien recomienda desde Argentina gana en pesos, como siempre", async () => {
  const { d, calls } = deps({
    attribution: { id: 5, referrerUserId: 20, referrerCountryCode: "AR", referrerHasMp: true },
  });
  const res = await applyIntlReferralReward({ orderId: 7, paymentId: "p1" }, d);
  // 301 centavos × 1450 = 4364 pesos de comisión; la mitad = 2182.
  assert.deepEqual(res, { status: "CREATED_ARS", referrerUserId: 20, amountArs: 2182 });
  assert.deepEqual(calls.ars[0], {
    attributionId: 5,
    paymentId: "p1",
    saleRef: "ALBUM_ORDER:7",
    platformFeeArs: 4364,
    referralAmountArs: 2182,
  });
});

test("sin país cargado cuenta como Argentina", async () => {
  const { d } = deps({ attribution: { id: 5, referrerUserId: 20, referrerCountryCode: null, referrerHasMp: true } });
  assert.equal((await applyIntlReferralReward({ orderId: 7, paymentId: "p1" }, d)).status, "CREATED_ARS");
});

test("en Argentina, sin Mercado Pago conectado no se acredita (misma regla que en pesos)", async () => {
  const { d } = deps({ attribution: { id: 5, referrerUserId: 20, referrerCountryCode: "AR", referrerHasMp: false } });
  assert.deepEqual(await applyIntlReferralReward({ orderId: 7, paymentId: "p1" }, d), {
    status: "SKIPPED",
    reason: "REFERRER_WITHOUT_MP",
  });
});

test("sin cotización del peso, avisa con error (se reintenta con el próximo aviso de pago)", async () => {
  const { d } = deps({
    attribution: { id: 5, referrerUserId: 20, referrerCountryCode: "AR", referrerHasMp: true },
    arsRate: null,
  });
  await assert.rejects(applyIntlReferralReward({ orderId: 7, paymentId: "p1" }, d));
});

test("sin comisión registrada o sin quien recomendó, no hace nada", async () => {
  assert.equal((await applyIntlReferralReward({ orderId: 7, paymentId: "p" }, deps({ commission: null }).d)).status, "SKIPPED");
  assert.equal((await applyIntlReferralReward({ orderId: 7, paymentId: "p" }, deps({ attribution: null }).d)).status, "SKIPPED");
});

test("no se premia a sí mismo", async () => {
  const { d } = deps({ attribution: { id: 5, referrerUserId: 10, referrerCountryCode: "MX", referrerHasMp: true } });
  assert.deepEqual(await applyIntlReferralReward({ orderId: 7, paymentId: "p" }, d), { status: "SKIPPED", reason: "SELF" });
});
