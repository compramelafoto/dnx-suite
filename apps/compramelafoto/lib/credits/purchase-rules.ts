/**
 * Compra de créditos en pesos (Argentina) con Mercado Pago a la cuenta de DNX: reglas puras.
 * 1 peso pagado = 1 peso en créditos (bolsillo de comprados, no vence).
 */

/** Clave en SystemSettings con los montos sugeridos en pesos, p. ej. "[15000,30000,60000]". */
export const ARS_PACKS_SETTING_KEY = "clf_credits_packs_ars";
export const DEFAULT_ARS_PACKS = [15000, 30000, 60000];
/** Mínimo por compra en pesos (≈10 USD, para que la comisión fija no se coma la compra). */
export const MIN_ARS_PURCHASE = 15000;
export const MAX_ARS_PURCHASE = 2_000_000;
/** Versión de los términos de créditos que acepta el fotógrafo al comprar. */
export const CREDITS_TERMS_VERSION = "2026-12-04";

/** Lee los montos de la configuración; si no sirven, usa los de siempre. */
export function parseArsPacks(raw: string | null | undefined): number[] {
  if (!raw) return DEFAULT_ARS_PACKS;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_ARS_PACKS;
    const packs = [...new Set(parsed.map(Number))]
      .filter((n) => Number.isInteger(n) && n >= MIN_ARS_PURCHASE && n <= MAX_ARS_PURCHASE)
      .sort((a, b) => a - b);
    return packs.length ? packs : DEFAULT_ARS_PACKS;
  } catch {
    return DEFAULT_ARS_PACKS;
  }
}

export function validArsPurchase(pesos: number): boolean {
  return Number.isInteger(pesos) && pesos >= MIN_ARS_PURCHASE && pesos <= MAX_ARS_PURCHASE;
}

/**
 * Referencia del pago: `credits_<userId>_<nonce>`. Sin ":" a propósito: el webhook general de
 * ventas toma el número después de ":" como número de pedido.
 */
export function buildCreditsReference(userId: number, nonce: string): string {
  return `credits_${userId}_${nonce.replace(/[^a-zA-Z0-9]/g, "")}`;
}

export function parseCreditsReference(ref: string | null | undefined): { userId: number } | null {
  const m = /^credits_(\d+)_[a-zA-Z0-9]+$/.exec(ref ?? "");
  if (!m) return null;
  const userId = Number(m[1]);
  return Number.isSafeInteger(userId) && userId > 0 ? { userId } : null;
}

export function isCreditsReference(ref: string | null | undefined): boolean {
  return (ref ?? "").startsWith("credits_");
}

export type PaymentForCredits = {
  id: string | number;
  status: string;
  currency_id: string;
  transaction_amount: number;
  external_reference: string | null;
};

/** Qué acreditar por un pago de Mercado Pago, o por qué no. */
export function creditFromPayment(
  pay: PaymentForCredits,
):
  | { ok: true; userId: number; amountMinor: number; externalRef: string; paidPesos: number }
  | { ok: false; reason: string } {
  const ref = parseCreditsReference(pay.external_reference);
  if (!ref) return { ok: false, reason: "no_es_compra_de_creditos" };
  if (pay.status !== "approved") return { ok: false, reason: `estado_${pay.status}` };
  if (pay.currency_id !== "ARS") return { ok: false, reason: "moneda" };
  const paid = Number(pay.transaction_amount);
  if (!Number.isFinite(paid) || paid < MIN_ARS_PURCHASE) return { ok: false, reason: "monto" };
  return {
    ok: true,
    userId: ref.userId,
    amountMinor: Math.round(paid * 100),
    externalRef: `mp:${pay.id}`,
    paidPesos: paid,
  };
}
