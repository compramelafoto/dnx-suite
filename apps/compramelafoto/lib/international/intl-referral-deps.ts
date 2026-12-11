import { ReferralProgram, prisma } from "@/lib/prisma";
import { addCreditMovement, isUniqueViolation } from "@/lib/credits/store";
import { ensureFxRate } from "./fx-store";
import type { IntlReferralDeps } from "./intl-referral";
import { referralCreditRef } from "@/lib/referral/foreign-referrer-credit";

export const defaultIntlReferralDeps: IntlReferralDeps = {
  loadCommission: async (orderId) => {
    const m = await prisma.clfCreditMovement.findFirst({
      where: { orderId, type: "COMMISSION" },
      select: { userId: true, amountMinor: true },
    });
    if (!m) return null;
    return { ownerUserId: m.userId, commissionUsdCents: Math.abs(m.amountMinor) };
  },
  findAttribution: async (referredUserId) => {
    const a = await prisma.referralAttribution.findFirst({
      where: {
        referredUserId,
        referralProgram: ReferralProgram.PHOTOGRAPHER_REFERRAL,
        status: "ACTIVE",
        endsAt: { gt: new Date() },
      },
      select: {
        id: true,
        referrerUserId: true,
        referrerUser: { select: { countryCode: true, mpUserId: true, mpConnectedAt: true } },
      },
    });
    if (!a) return null;
    return {
      id: a.id,
      referrerUserId: a.referrerUserId,
      referrerCountryCode: a.referrerUser.countryCode,
      referrerHasMp: Boolean(a.referrerUser.mpUserId || a.referrerUser.mpConnectedAt),
    };
  },
  latestArsRate: () => ensureFxRate("ARS"),
  addUsdCredit: (p) =>
    addCreditMovement({
      userId: p.userId,
      currency: "USD",
      type: "REFERRAL",
      bucket: "EARNED",
      expiresAt: p.expiresAt,
      amountMinor: p.amountUsdCents,
      orderId: p.orderId,
      externalRef: referralCreditRef(`ALBUM_ORDER:${p.orderId}`),
      note: p.note,
    }),
  addArsEarning: async (p) => {
    try {
      await prisma.referralEarning.create({
        data: {
          attributionId: p.attributionId,
          paymentId: p.paymentId,
          saleRef: p.saleRef,
          platformFeeCents: p.platformFeeArs,
          referralAmountCents: p.referralAmountArs,
          platformNetCents: p.platformFeeArs - p.referralAmountArs,
          referralProgram: ReferralProgram.PHOTOGRAPHER_REFERRAL,
        },
      });
      return true;
    } catch (err) {
      if (isUniqueViolation(err)) return false;
      throw err;
    }
  },
};
