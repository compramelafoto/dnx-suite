import { prisma } from "@/lib/prisma";
import { recalcPendingPayoutRequestsForReferrers } from "@/lib/referral/recalc-pending-payout-requests";

/**
 * Si un fotógrafo pagó la comisión de una venta con su saldo de referidos y esa venta se
 * devuelve, el saldo usado vuelve a quedar disponible. Antes se perdía.
 *
 * El consumo (`consume-referral-earnings-discount.ts`) marca las ganancias como aplicadas al
 * pedido; si cubrió una a medias, la partió en dos y creó una fila nueva con el sufijo
 * `#aplicado:<tipo>:<id>`. Al devolver se deshace eso.
 */

type OrderType = "ALBUM_ORDER" | "PRINT_ORDER";

export type AppliedEarningRow = {
  id: number;
  saleRef: string | null;
  referralAmountCents: number;
  reversedAt: Date | null;
};

export type SourceEarningRow = {
  id: number;
  appliedAt: Date | null;
  paidOutAt: Date | null;
  reversedAt: Date | null;
};

export type RestoreAction =
  /** Vuelve a quedar disponible tal cual. */
  | { kind: "restore"; id: number }
  /** Era la parte usada de una ganancia partida que sigue pendiente: se le suma y se borra esta fila. */
  | { kind: "merge"; id: number; intoId: number; amountCents: number }
  /** La ganancia de origen se anuló (su venta también se devolvió): no vuelve a contar. */
  | { kind: "void"; id: number }
  /** Su propia venta se devolvió: ya no cuenta, no se toca. */
  | { kind: "skip"; id: number };

export function appliedSuffix(orderType: OrderType, orderId: number): string {
  return `#aplicado:${orderType}:${orderId}`;
}

/** Referencia de la ganancia de origen de una fila partida, o null si no es partida. */
export function splitSourceRef(saleRef: string | null, orderType: OrderType, orderId: number): string | null {
  const suffix = appliedSuffix(orderType, orderId);
  if (!saleRef || !saleRef.endsWith(suffix)) return null;
  const base = saleRef.slice(0, -suffix.length);
  return base || null;
}

/** Decide qué hacer con una ganancia que se había usado para pagar la comisión del pedido devuelto. Pura. */
export function planReferralDiscountRestore(
  row: AppliedEarningRow,
  isSplit: boolean,
  source: SourceEarningRow | null,
): RestoreAction {
  if (row.reversedAt) return { kind: "skip", id: row.id };
  if (!isSplit || !source) return { kind: "restore", id: row.id };
  if (source.reversedAt) return { kind: "void", id: row.id };
  if (source.appliedAt == null && source.paidOutAt == null) {
    return { kind: "merge", id: row.id, intoId: source.id, amountCents: row.referralAmountCents };
  }
  return { kind: "restore", id: row.id };
}

/** Repone el saldo de referidos que pagó la comisión de un pedido devuelto. Idempotente; no lanza. */
export async function restoreReferralDiscountForRefundedOrder(orderType: OrderType, orderId: number): Promise<void> {
  try {
    const referrers = await prisma.$transaction(async (tx) => {
      const rows = await tx.referralEarning.findMany({
        where: { appliedToOrderId: orderId, appliedToOrderType: orderType, appliedAt: { not: null }, paidOutAt: null },
        select: {
          id: true,
          saleRef: true,
          referralAmountCents: true,
          reversedAt: true,
          attributionId: true,
          attribution: { select: { referrerUserId: true } },
        },
      });
      const touched = new Set<number>();
      const clear = { appliedAt: null, appliedToOrderId: null, appliedToOrderType: null };
      for (const row of rows) {
        const ref = splitSourceRef(row.saleRef, orderType, orderId);
        let source: SourceEarningRow | null = null;
        if (ref) {
          const byId = /^EARNING:(\d+)$/.exec(ref);
          source = await tx.referralEarning.findFirst({
            where: byId ? { id: Number(byId[1]) } : { saleRef: ref, attributionId: row.attributionId },
            select: { id: true, appliedAt: true, paidOutAt: true, reversedAt: true },
          });
        }
        const action = planReferralDiscountRestore(row, ref != null, source);
        if (action.kind === "skip") continue;
        if (action.kind === "merge") {
          await tx.referralEarning.update({
            where: { id: action.intoId },
            data: { referralAmountCents: { increment: action.amountCents } },
          });
          await tx.referralEarning.delete({ where: { id: action.id } });
        } else if (action.kind === "void") {
          await tx.referralEarning.update({ where: { id: action.id }, data: { ...clear, reversedAt: new Date() } });
        } else {
          await tx.referralEarning.update({ where: { id: action.id }, data: clear });
        }
        touched.add(row.attribution.referrerUserId);
      }
      return [...touched];
    });
    if (referrers.length > 0) {
      console.info("[referral] saldo de referidos repuesto por devolución", { orderType, orderId, referrers });
      await recalcPendingPayoutRequestsForReferrers(referrers);
    }
  } catch (err) {
    console.error("restoreReferralDiscountForRefundedOrder", { orderType, orderId, err });
  }
}
