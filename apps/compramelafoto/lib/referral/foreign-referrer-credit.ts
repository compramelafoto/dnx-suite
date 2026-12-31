/**
 * Quien recomienda vive fuera de Argentina: en vez de una ganancia en pesos (`ReferralEarning`),
 * que no puede cobrar ni usar, recibe crédito en dólares en su saldo (`REFERRAL`, ganados,
 * vence a los 12 meses). Vale para ventas en pesos de un fotógrafo argentino (acá se convierte
 * ARS → USD) y para ventas internacionales (`lib/international/intl-referral.ts`).
 *
 * Una sola vez por venta: la referencia externa `referral:<saleRef>` es única.
 * Si la venta se devuelve, `reverseForeignReferrerCredit` descuenta lo acreditado.
 */
import { walletCurrencyFor } from "@/lib/credits/ledger";
import { earnedExpiry } from "@/lib/credits/config";

export function referralCreditRef(saleRef: string): string {
  return `referral:${saleRef}`;
}

export function referralCreditReversalRef(saleRef: string): string {
  return `referral-reverso:${saleRef}`;
}

/** ¿El crédito de quien recomienda va en dólares? (vive fuera de Argentina) */
export function referrerGetsUsdCredit(countryCode: string | null | undefined): boolean {
  return walletCurrencyFor(countryCode) === "USD";
}

/** Pesos enteros → centavos de dólar, para abajo (a favor de DNX, como el resto del redondeo). */
export function arsWholeToUsdCents(ars: number, unitsPerUsd: number): number {
  if (!(unitsPerUsd > 0) || !(ars > 0)) return 0;
  return Math.floor((ars * 100) / unitsPerUsd);
}

export type ForeignReferrerCreditDeps = {
  latestArsRate: () => Promise<{ unitsPerUsdBuy: string } | null>;
  addCredit: (m: {
    userId: number;
    currency: "USD";
    type: "REFERRAL";
    bucket: "EARNED";
    amountMinor: number;
    expiresAt: Date;
    externalRef: string;
    localCurrency: string;
    localAmount: number;
    fxUnitsPerUsd: string;
    note: string;
  }) => Promise<boolean>;
  now?: () => Date;
};

/**
 * Acredita en dólares la parte de quien recomendó de una venta en pesos.
 * `referralAmountArs`: lo que le tocaría en pesos (misma regla que `ReferralEarning`).
 */
export async function creditForeignReferrerFromArs(
  params: { referrerUserId: number; saleRef: string; referralAmountArs: number },
  deps?: ForeignReferrerCreditDeps,
): Promise<{ status: "CREATED"; amountUsdCents: number } | { status: "ALREADY" } | { status: "ZERO" }> {
  const d = deps ?? (await import("./foreign-referrer-credit-deps")).defaultForeignReferrerCreditDeps;
  const rate = await d.latestArsRate();
  if (!rate) throw new Error(`[referral] ${params.saleRef} sin cotización de ARS para pasar a dólares`);
  const amountUsdCents = arsWholeToUsdCents(params.referralAmountArs, Number(rate.unitsPerUsdBuy));
  if (amountUsdCents <= 0) return { status: "ZERO" };
  const now = d.now ? d.now() : new Date();
  const created = await d.addCredit({
    userId: params.referrerUserId,
    currency: "USD",
    type: "REFERRAL",
    bucket: "EARNED",
    amountMinor: amountUsdCents,
    expiresAt: earnedExpiry(now),
    externalRef: referralCreditRef(params.saleRef),
    localCurrency: "ARS",
    localAmount: params.referralAmountArs,
    fxUnitsPerUsd: rate.unitsPerUsdBuy,
    note: "Venta de un fotógrafo que recomendaste",
  });
  return created ? { status: "CREATED", amountUsdCents } : { status: "ALREADY" };
}
