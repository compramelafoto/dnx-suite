import { test } from "node:test";
import assert from "node:assert/strict";
import { advanceGiftDecision, computeWallet } from "./wallet";
import { applyIntlCommission, type IntlCommissionDeps } from "./intl-finalize";
import { buildIntlSalesReport } from "./intl-sales-report";
import { movementLabel } from "./wallet-labels";
import { ADVANCE_GIFT_LIMIT } from "./pilot";

const at = new Date("2026-12-16T12:00:00Z");

test("el cupo de la promoción es de 50", () => {
  assert.equal(ADVANCE_GIFT_LIMIT, 50);
});

test("regala lo que todavía debe del adelanto si queda cupo", () => {
  assert.deepEqual(advanceGiftDecision({ advanceDebtUsdCents: 2500, alreadyGifted: false, giftedSoFar: 3, limit: 50 }), {
    gift: true,
    amountUsdCents: 2500,
  });
});

test("no regala si ya se completó el cupo, si ya se lo regalaron o si no debe nada", () => {
  assert.deepEqual(advanceGiftDecision({ advanceDebtUsdCents: 2500, alreadyGifted: false, giftedSoFar: 50, limit: 50 }), {
    gift: false,
    reason: "FULL",
  });
  assert.deepEqual(advanceGiftDecision({ advanceDebtUsdCents: 2500, alreadyGifted: true, giftedSoFar: 3, limit: 50 }), {
    gift: false,
    reason: "ALREADY",
  });
  assert.deepEqual(advanceGiftDecision({ advanceDebtUsdCents: 0, alreadyGifted: false, giftedSoFar: 3, limit: 50 }), {
    gift: false,
    reason: "NO_DEBT",
  });
});

test("el adelanto regalado cancela la deuda sin tocar el saldo", () => {
  assert.deepEqual(
    computeWallet([
      { type: "ADVANCE", amountUsdCents: 2500, createdAt: at, note: null },
      { type: "COMMISSION", amountUsdCents: -38, createdAt: at, note: null },
      { type: "ADVANCE_GIFTED", amountUsdCents: 0, createdAt: at, note: JSON.stringify({ repaidUsdCents: 2500 }) },
    ]),
    { balanceUsdCents: 2462, advanceDebtUsdCents: 0 },
  );
});

test("el movimiento se muestra como adelanto regalado", () => {
  const label = movementLabel({
    type: "ADVANCE_GIFTED",
    amountUsdCents: 0,
    orderId: null,
    localCurrency: null,
    localAmount: null,
    note: JSON.stringify({ repaidUsdCents: 2500 }),
  } as Parameters<typeof movementLabel>[0]);
  assert.match(label, /Adelanto regalado/);
  assert.match(label, /25,00/);
});

function deps(over: Partial<IntlCommissionDeps> = {}) {
  const gifts: number[] = [];
  const giftMails: string[] = [];
  const d: IntlCommissionDeps = {
    loadOrder: async () => ({
      id: 5,
      currency: "COP",
      pricingSnapshot: { intlV1: { commissionStored: 150000, currency: "COP" } },
      ownerUserId: 1659,
      ownerEmail: "v@example.com",
    }),
    latestFxRate: async () => ({ id: "fx1", unitsPerUsdBuy: "4000", unitsPerUsdSell: "4000", fetchedAt: new Date() }),
    recordCommission: async (p) => ({ created: true, balanceBefore: 2500, balanceAfter: 2500 - p.amountUsdCents }),
    sendLowBalanceEmail: async () => {},
    giftAdvanceIfEligible: async (userId) => {
      gifts.push(userId);
      return { gifted: true, amountUsdCents: 2500 };
    },
    sendAdvanceGiftEmail: async (to) => {
      giftMails.push(to);
    },
    ...over,
  };
  return { d, gifts, giftMails };
}

test("con la venta revisa la promoción y avisa por correo si le tocó", async () => {
  const { d, gifts, giftMails } = deps();
  await applyIntlCommission(5, d);
  assert.deepEqual(gifts, [1659]);
  assert.deepEqual(giftMails, ["v@example.com"]);
});

test("si la comisión ya estaba registrada no vuelve a revisar la promoción", async () => {
  const { d, gifts } = deps({
    recordCommission: async () => ({ created: false, balanceBefore: 2462, balanceAfter: 2462 }),
  });
  await applyIntlCommission(5, d);
  assert.deepEqual(gifts, []);
});

test("un error en la promoción no frena la venta", async () => {
  const { d, giftMails } = deps({
    giftAdvanceIfEligible: async () => {
      throw new Error("base caída");
    },
  });
  const res = await applyIntlCommission(5, d);
  assert.equal(res.created, true);
  assert.deepEqual(giftMails, []);
});

test("el informe separa los adelantos regalados de los devueltos", () => {
  const report = buildIntlSalesReport({
    orders: [],
    movements: [
      { userId: 1, type: "ADVANCE", amountMinor: 2500, orderId: null, fxUnitsPerUsd: null, note: null, createdAt: at },
      { userId: 2, type: "ADVANCE", amountMinor: 2500, orderId: null, fxUnitsPerUsd: null, note: null, createdAt: at },
      {
        userId: 1,
        type: "ADVANCE_GIFTED",
        amountMinor: 0,
        orderId: null,
        fxUnitsPerUsd: null,
        note: JSON.stringify({ repaidUsdCents: 2500 }),
        createdAt: at,
      },
    ],
    owners: [],
    latestUnitsPerUsd: {},
  });
  assert.equal(report.advancesGiftedUsdCents, 2500);
  assert.equal(report.advancesGiftedCount, 1);
  assert.equal(report.advancesRepaidUsdCents, 0);
  assert.equal(report.adjustmentsUsdCents, 0);
});
