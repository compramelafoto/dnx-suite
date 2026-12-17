/**
 * Billetera en dólares del piloto internacional. Desde la etapa 1 de créditos guarda en el libro
 * nuevo (`ClfCreditMovement`, moneda USD) a través de `lib/credits/store.ts`; las firmas no
 * cambian, así el resto del piloto no se toca. La tabla vieja `ClfIntlWalletMovement` queda
 * congelada (sólo la lee el script `scripts/credits/copiar-saldo-piloto.ts`).
 */
import { prisma } from "@/lib/prisma";
import { toPilotMovement } from "@/lib/credits/pilot-compat";
import {
  addCreditMovement,
  addCreditMovements,
  findFirstCreditOfType,
  listCreditMovements,
} from "@/lib/credits/store";
import { ADVANCE_USD_CENTS } from "./pilot";
import { userUsesIntlWallet } from "./intl-eligibility";
import { computeWallet } from "./wallet";

const DAY_MS = 24 * 60 * 60 * 1000;

export async function getWalletState(userId: number) {
  const movements = (await listCreditMovements(userId, "USD")).map(toPilotMovement);
  const { balanceUsdCents, advanceDebtUsdCents } = computeWallet(movements);
  const since = Date.now() - 30 * DAY_MS;
  const last30DaysCommissionUsdCents = movements
    .filter((m) => m.type === "COMMISSION" && m.createdAt.getTime() >= since)
    .reduce((acc, m) => acc - m.amountUsdCents, 0);
  return { balanceUsdCents, advanceDebtUsdCents, last30DaysCommissionUsdCents, movements };
}

/** Da el adelanto de 25 USD una sola vez por cuenta de Mercado Pago. */
export async function ensureAdvanceGranted(userId: number): Promise<"GRANTED" | "ALREADY" | "NOT_ELIGIBLE"> {
  if (!(await userUsesIntlWallet(userId))) return "NOT_ELIGIBLE";
  // La cuenta de Mercado Pago es la propia que pegó en «Cobros internacionales» (con la que cobra);
  // si no tiene, la de la conexión de siempre. El id de usuario de Mercado Pago es el mismo en las dos.
  const [own, user] = await Promise.all([
    prisma.clfIntlCollectionAccount.findFirst({
      where: { userId, status: "ACTIVE", provider: "MERCADOPAGO_OWN", accountId: { not: null } },
      orderBy: { connectedAt: "desc" },
      select: { accountId: true },
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { mpUserId: true } }),
  ]);
  const mpUserId = own?.accountId ?? (user?.mpUserId ? String(user.mpUserId) : null);
  if (!mpUserId) return "NOT_ELIGIBLE";
  const [sameOauth, sameOwn] = await Promise.all([
    prisma.user.findMany({ where: { mpUserId }, select: { id: true } }),
    prisma.clfIntlCollectionAccount.findMany({
      where: { provider: "MERCADOPAGO_OWN", accountId: mpUserId },
      select: { userId: true },
    }),
  ]);
  const sameAccount = [...new Set([userId, ...sameOauth.map((u) => u.id), ...sameOwn.map((a) => a.userId)])];
  const existing = await findFirstCreditOfType(sameAccount, "ADVANCE");
  if (existing) return existing.userId === userId ? "ALREADY" : "NOT_ELIGIBLE";
  const created = await addCreditMovement({
    userId,
    currency: "USD",
    type: "ADVANCE",
    amountMinor: ADVANCE_USD_CENTS,
    externalRef: `advance:mp:${mpUserId}`,
    note: "Adelanto inicial del piloto",
  });
  return created ? "GRANTED" : "ALREADY";
}

/** Descuenta la comisión de un pedido. Una sola vez por pedido (índice único orderId + type). */
export async function recordCommission(params: {
  userId: number;
  orderId: number;
  localCurrency: string;
  localAmount: number;
  fxRateId: string | null;
  fxUnitsPerUsd: string | null;
  amountUsdCents: number;
}): Promise<{ created: boolean; balanceBefore: number; balanceAfter: number }> {
  const before = (await getWalletState(params.userId)).balanceUsdCents;
  const amount = Math.abs(params.amountUsdCents);
  const created = await addCreditMovement({
    userId: params.userId,
    currency: "USD",
    type: "COMMISSION",
    amountMinor: -amount,
    orderId: params.orderId,
    localCurrency: params.localCurrency,
    localAmount: params.localAmount,
    fxRateId: params.fxRateId,
    fxUnitsPerUsd: params.fxUnitsPerUsd,
  });
  if (!created) return { created: false, balanceBefore: before, balanceAfter: before };
  return { created: true, balanceBefore: before, balanceAfter: before - amount };
}

/** Registra una recarga de PayPal (y la devolución del adelanto, si la incluye). Una vez por captura. */
export async function recordTopUp(params: {
  userId: number;
  captureId: string;
  paidUsdCents: number;
  /** Lo que va al saldo (lo pagado menos el adelanto devuelto). */
  creditUsdCents: number;
  advanceRepaidUsdCents: number;
}): Promise<{ created: boolean }> {
  const list = [
    {
      userId: params.userId,
      currency: "USD" as const,
      type: "PURCHASE",
      amountMinor: params.creditUsdCents,
      externalRef: params.captureId,
      note: JSON.stringify({ paidUsdCents: params.paidUsdCents }),
    },
  ];
  if (params.advanceRepaidUsdCents > 0) {
    list.push({
      userId: params.userId,
      currency: "USD" as const,
      type: "ADVANCE_REPAID",
      amountMinor: 0,
      externalRef: `${params.captureId}:advance`,
      note: JSON.stringify({ repaidUsdCents: params.advanceRepaidUsdCents }),
    });
  }
  return { created: await addCreditMovements(list) };
}

export async function recordAdjustment(params: {
  userId: number;
  amountUsdCents: number;
  note: string;
  createdByUserId: number;
}): Promise<void> {
  await addCreditMovement({
    userId: params.userId,
    currency: "USD",
    type: "ADJUSTMENT",
    amountMinor: params.amountUsdCents,
    note: params.note,
    createdByUserId: params.createdByUserId,
  });
}
