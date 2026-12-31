/**
 * Venta internacional devuelta: la comisión que se le había descontado al fotógrafo de su saldo en
 * dólares vuelve a su saldo, por el mismo monto en dólares (con la cotización de ese día). Una sola
 * vez por pedido (índice único orderId + type en `ClfCreditMovement`).
 */
export const COMMISSION_REFUND_TYPE = "COMMISSION_REFUND";

export type CommissionMovement = {
  userId: number;
  amountMinor: number;
  localCurrency: string | null;
  localAmount: number | null;
  fxRateId: string | null;
  fxUnitsPerUsd: string | null;
};

export type CommissionRefund = {
  userId: number;
  currency: "USD";
  type: typeof COMMISSION_REFUND_TYPE;
  amountMinor: number;
  orderId: number;
  localCurrency: string | null;
  localAmount: number | null;
  fxRateId: string | null;
  fxUnitsPerUsd: string | null;
};

/** Movimiento que devuelve la comisión de un pedido. Pura; null si no hay nada que devolver. */
export function commissionRefundFor(orderId: number, commission: CommissionMovement | null): CommissionRefund | null {
  if (!commission) return null;
  const amount = Math.abs(Math.round(commission.amountMinor));
  if (amount <= 0) return null;
  return {
    userId: commission.userId,
    currency: "USD",
    type: COMMISSION_REFUND_TYPE,
    amountMinor: amount,
    orderId,
    localCurrency: commission.localCurrency,
    localAmount: commission.localAmount,
    fxRateId: commission.fxRateId,
    fxUnitsPerUsd: commission.fxUnitsPerUsd,
  };
}

export type IntlRefundDeps = {
  findCommission: (orderId: number) => Promise<CommissionMovement | null>;
  addMovement: (m: CommissionRefund) => Promise<boolean>;
};

/** Devuelve al saldo en dólares la comisión de un pedido internacional devuelto. No lanza. */
export async function refundIntlCommission(orderId: number, deps?: IntlRefundDeps): Promise<{ refunded: boolean }> {
  try {
    const d = deps ?? (await defaultDeps());
    const refund = commissionRefundFor(orderId, await d.findCommission(orderId));
    if (!refund) return { refunded: false };
    const created = await d.addMovement(refund);
    if (created) console.info("[intl] comisión devuelta al saldo", { orderId, amountUsdCents: refund.amountMinor });
    return { refunded: created };
  } catch (err) {
    console.error("[intl] no se pudo devolver la comisión", { orderId, err });
    return { refunded: false };
  }
}

async function defaultDeps(): Promise<IntlRefundDeps> {
  const { prisma } = await import("@/lib/prisma");
  const { addCreditMovement } = await import("@/lib/credits/store");
  return {
    findCommission: (orderId) =>
      prisma.clfCreditMovement.findFirst({
        where: { orderId, type: "COMMISSION", currency: "USD" },
        select: {
          userId: true,
          amountMinor: true,
          localCurrency: true,
          localAmount: true,
          fxRateId: true,
          fxUnitsPerUsd: true,
        },
      }),
    addMovement: (m) => addCreditMovement(m),
  };
}
