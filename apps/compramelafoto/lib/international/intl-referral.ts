/**
 * Premio por recomendar en ventas internacionales.
 *
 * Cuando un fotógrafo de otro país vende, quien lo recomendó gana la mitad de la comisión,
 * igual que en Argentina (`REFERRAL_PROGRAM_FEE_SHARE`):
 * - si quien recomendó es de Argentina: ganancia de referido en pesos (la misma de siempre,
 *   se ve en su sección Referidos), convertida con la cotización oficial guardada;
 * - si es de otro país: crédito en dólares en su saldo (no se retira; paga sus comisiones).
 *
 * La comisión se toma del movimiento COMMISSION ya registrado, así un reintento da el mismo
 * monto. Una sola vez por pedido (índices únicos de cada tabla).
 */
import { ReferralProgram } from "@/lib/prisma";
import { REFERRAL_PROGRAM_FEE_SHARE } from "@/lib/referral/referral-program";
import { earnedExpiry } from "@/lib/credits/config";
import { walletCurrencyFor } from "@/lib/credits/ledger";
import { pickRate } from "./fx";

export const INTL_REFERRAL_SHARE = REFERRAL_PROGRAM_FEE_SHARE[ReferralProgram.PHOTOGRAPHER_REFERRAL];

/** Mitad de la comisión, en centavos de dólar (para abajo). */
export function intlReferralShareUsdCents(commissionUsdCents: number): number {
  const c = Math.max(0, Math.round(Number(commissionUsdCents) || 0));
  return Math.floor(c * INTL_REFERRAL_SHARE);
}

/** Centavos de dólar → pesos enteros (los montos de referidos en CLF son pesos enteros). */
export function usdCentsToArsWhole(usdCents: number, unitsPerUsd: number): number {
  if (!(unitsPerUsd > 0)) return 0;
  return Math.floor((Math.max(0, usdCents) * unitsPerUsd) / 100);
}

export type IntlReferralAttribution = {
  id: number;
  referrerUserId: number;
  referrerCountryCode: string | null;
  referrerHasMp: boolean;
};

export type IntlReferralDeps = {
  /** Comisión ya descontada al fotógrafo por este pedido (centavos de dólar, positiva). */
  loadCommission: (orderId: number) => Promise<{ ownerUserId: number; commissionUsdCents: number } | null>;
  findAttribution: (referredUserId: number) => Promise<IntlReferralAttribution | null>;
  latestArsRate: () => Promise<{ unitsPerUsdBuy: string; unitsPerUsdSell: string } | null>;
  addUsdCredit: (p: {
    userId: number;
    orderId: number;
    amountUsdCents: number;
    expiresAt: Date;
    note: string;
  }) => Promise<boolean>;
  addArsEarning: (p: {
    attributionId: number;
    paymentId: string;
    saleRef: string;
    platformFeeArs: number;
    referralAmountArs: number;
  }) => Promise<boolean>;
  now?: () => Date;
};

export type IntlReferralResult =
  | { status: "CREATED_USD"; referrerUserId: number; amountUsdCents: number }
  | { status: "CREATED_ARS"; referrerUserId: number; amountArs: number }
  | { status: "ALREADY" }
  | { status: "SKIPPED"; reason: "NO_COMMISSION" | "NO_ATTRIBUTION" | "SELF" | "ZERO" | "REFERRER_WITHOUT_MP" };

export async function applyIntlReferralReward(
  params: { orderId: number; paymentId: string },
  deps?: IntlReferralDeps,
): Promise<IntlReferralResult> {
  const d = deps ?? (await import("./intl-referral-deps")).defaultIntlReferralDeps;
  const commission = await d.loadCommission(params.orderId);
  if (!commission || commission.commissionUsdCents <= 0) return { status: "SKIPPED", reason: "NO_COMMISSION" };
  const attribution = await d.findAttribution(commission.ownerUserId);
  if (!attribution) return { status: "SKIPPED", reason: "NO_ATTRIBUTION" };
  if (attribution.referrerUserId === commission.ownerUserId) return { status: "SKIPPED", reason: "SELF" };

  const shareUsdCents = intlReferralShareUsdCents(commission.commissionUsdCents);
  if (shareUsdCents <= 0) return { status: "SKIPPED", reason: "ZERO" };

  if (walletCurrencyFor(attribution.referrerCountryCode) === "USD") {
    const now = d.now ? d.now() : new Date();
    const created = await d.addUsdCredit({
      userId: attribution.referrerUserId,
      orderId: params.orderId,
      amountUsdCents: shareUsdCents,
      expiresAt: earnedExpiry(now),
      note: `Venta de un fotógrafo que recomendaste (pedido #${params.orderId})`,
    });
    return created
      ? { status: "CREATED_USD", referrerUserId: attribution.referrerUserId, amountUsdCents: shareUsdCents }
      : { status: "ALREADY" };
  }

  // Argentina: misma regla que las ventas en pesos (sin Mercado Pago conectado no se acredita).
  if (!attribution.referrerHasMp) return { status: "SKIPPED", reason: "REFERRER_WITHOUT_MP" };
  const rate = await d.latestArsRate();
  if (!rate) throw new Error(`[intl-referral] pedido ${params.orderId} sin cotización de ARS`);
  const unitsPerUsd = pickRate(rate, "BUY");
  const platformFeeArs = usdCentsToArsWhole(commission.commissionUsdCents, unitsPerUsd);
  const referralAmountArs = Math.floor(platformFeeArs * INTL_REFERRAL_SHARE);
  if (referralAmountArs <= 0) return { status: "SKIPPED", reason: "ZERO" };
  const created = await d.addArsEarning({
    attributionId: attribution.id,
    paymentId: params.paymentId,
    saleRef: `ALBUM_ORDER:${params.orderId}`,
    platformFeeArs,
    referralAmountArs,
  });
  return created
    ? { status: "CREATED_ARS", referrerUserId: attribution.referrerUserId, amountArs: referralAmountArs }
    : { status: "ALREADY" };
}
