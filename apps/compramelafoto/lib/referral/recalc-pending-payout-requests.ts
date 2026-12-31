import { prisma } from "@/lib/prisma";
import { PAYOUT_AUTO_CANCEL_NOTE, availableEarningWhere, nextPendingPayoutState } from "@/lib/referral/balance-rules";

/**
 * Ajusta los pedidos de cobro PENDING de cada referidor al saldo que le queda: tras revertir
 * comisiones por reembolso o tras usarlas como descuento en sus propias ventas. Si no queda
 * saldo, el pedido se cierra con una nota (antes quedaba abierto por un monto que ya no existía).
 */
export async function recalcPendingPayoutRequestsForReferrers(referrerUserIds: number[]) {
  const uniq = [...new Set(referrerUserIds)];
  for (const referrerUserId of uniq) {
    const pending = await prisma.referralPayoutRequest.findMany({
      where: { referrerUserId, status: "PENDING" },
      select: { id: true, amountCents: true, notes: true },
    });
    if (pending.length === 0) continue;
    const agg = await prisma.referralEarning.aggregate({
      where: { attribution: { referrerUserId }, ...availableEarningWhere },
      _sum: { referralAmountCents: true },
    });
    const available = agg._sum.referralAmountCents ?? 0;
    for (const req of pending) {
      const next = nextPendingPayoutState({ requestedPesos: req.amountCents, availablePesos: available });
      if (!next.cancel && next.amountCents === req.amountCents) continue;
      await prisma.referralPayoutRequest.update({
        where: { id: req.id },
        data: next.cancel
          ? {
              status: "CANCELLED",
              notes: req.notes ? `${req.notes}\n${PAYOUT_AUTO_CANCEL_NOTE}` : PAYOUT_AUTO_CANCEL_NOTE,
            }
          : { amountCents: next.amountCents },
      });
    }
  }
}
