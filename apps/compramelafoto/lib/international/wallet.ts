import {
  LOW_BALANCE_USD_CENTS,
  MAX_TOPUP_USD_CENTS,
  MIN_TOPUP_USD_CENTS,
  TOPUP_OPTIONS_USD_CENTS,
} from "./pilot";

export type WalletMovementType =
  | "ADVANCE"
  | "TOPUP"
  | "ADVANCE_REPAID"
  | "ADVANCE_GIFTED"
  | "COMMISSION"
  | "COMMISSION_REFUND"
  | "ADJUSTMENT";

export type WalletMovementLike = {
  type: string;
  amountUsdCents: number;
  createdAt: Date;
  note: string | null;
};

/** Monto devuelto (ADVANCE_REPAID) o regalado (ADVANCE_GIFTED) del adelanto, guardado en la nota. */
export function repaidFromNote(note: string | null): number {
  if (!note) return 0;
  try {
    const n = Number((JSON.parse(note) as { repaidUsdCents?: unknown }).repaidUsdCents);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
  } catch {
    return 0;
  }
}

/** Saldo = suma de movimientos. Deuda = adelantos − lo devuelto. */
export function computeWallet(movements: WalletMovementLike[]): {
  balanceUsdCents: number;
  advanceDebtUsdCents: number;
} {
  let balance = 0;
  let debt = 0;
  for (const m of movements) {
    balance += m.amountUsdCents;
    if (m.type === "ADVANCE") debt += m.amountUsdCents;
    if (m.type === "ADVANCE_REPAID" || m.type === "ADVANCE_GIFTED") debt -= repaidFromNote(m.note);
  }
  return { balanceUsdCents: balance, advanceDebtUsdCents: Math.max(0, debt) };
}

export function validateTopUp(chosenUsdCents: number): { ok: true } | { ok: false; message: string } {
  if (!Number.isInteger(chosenUsdCents)) return { ok: false, message: "El monto de la recarga no es válido." };
  if (chosenUsdCents < MIN_TOPUP_USD_CENTS) return { ok: false, message: "La recarga mínima es de 10 USD." };
  if (chosenUsdCents > MAX_TOPUP_USD_CENTS) return { ok: false, message: "La recarga máxima es de 1000 USD." };
  return { ok: true };
}

/** Lo que paga el fotógrafo: lo que elige cargar más el adelanto que todavía debe. */
export function topUpCharge(chosenUsdCents: number, advanceDebtUsdCents: number): number {
  return chosenUsdCents + Math.max(0, advanceDebtUsdCents);
}

/** Opciones fijas; recomienda la menor que cubre lo consumido en 30 días (sin historial, 25 USD). */
export function suggestTopUp(last30DaysCommissionUsdCents: number): { options: number[]; recommended: number } {
  const options = [...TOPUP_OPTIONS_USD_CENTS];
  const recommended =
    last30DaysCommissionUsdCents <= 0
      ? options[0]
      : options.find((o) => o >= last30DaysCommissionUsdCents) ?? options[options.length - 1];
  return { options, recommended };
}

export function crossedLowBalance(before: number, after: number): boolean {
  return before >= LOW_BALANCE_USD_CENTS && after < LOW_BALANCE_USD_CENTS;
}

/** El saldo pasó de positivo a cero o menos: se pausan las ventas. Una vez por cruce. */
export function crossedZero(before: number, after: number): boolean {
  return before > 0 && after <= 0;
}

/**
 * Reparte lo que pagó el fotógrafo: primero cancela el adelanto que debe al momento de
 * confirmar, y el resto va al saldo. Así nunca se pierde dinero si la deuda cambió.
 */
export function splitTopUpPayment(
  paidUsdCents: number,
  advanceDebtUsdCents: number,
): { creditUsdCents: number; advanceRepaidUsdCents: number } {
  const advanceRepaidUsdCents = Math.min(Math.max(0, advanceDebtUsdCents), Math.max(0, paidUsdCents));
  return { creditUsdCents: Math.max(0, paidUsdCents - advanceRepaidUsdCents), advanceRepaidUsdCents };
}

/**
 * Promoción «primeros 50»: con su primera venta, el adelanto que todavía debe se le regala.
 * Sólo si debe algo del adelanto, no se lo regalaron antes y queda cupo.
 */
export function advanceGiftDecision(p: {
  advanceDebtUsdCents: number;
  alreadyGifted: boolean;
  giftedSoFar: number;
  limit: number;
}): { gift: true; amountUsdCents: number } | { gift: false; reason: "NO_DEBT" | "ALREADY" | "FULL" } {
  if (p.alreadyGifted) return { gift: false, reason: "ALREADY" };
  if (p.advanceDebtUsdCents <= 0) return { gift: false, reason: "NO_DEBT" };
  if (p.giftedSoFar >= p.limit) return { gift: false, reason: "FULL" };
  return { gift: true, amountUsdCents: p.advanceDebtUsdCents };
}

/** Identidad del medio de cobro con la que se da el adelanto (una vez por cuenta real, no por usuario). */
export type AdvanceIdentity = { provider: "mp" | "wompi"; id: string };

/** Mercado Pago primero (como siempre); si no hay, la llave pública de Wompi. null: sin medio, no corresponde. */
export function pickAdvanceIdentity(input: {
  mpOwnAccountId: string | null;
  mpOauthUserId: string | null;
  wompiPublicKey: string | null;
}): AdvanceIdentity | null {
  const mp = input.mpOwnAccountId ?? input.mpOauthUserId;
  if (mp) return { provider: "mp", id: mp };
  if (input.wompiPublicKey) return { provider: "wompi", id: input.wompiPublicKey };
  return null;
}

export function advanceExternalRef(identity: AdvanceIdentity): string {
  return `advance:${identity.provider}:${identity.id}`;
}

/** Con un adelanto ya dado a esa cuenta: del mismo usuario es ALREADY, de otro usuario NOT_ELIGIBLE. */
export function advanceOutcomeForExisting(
  existing: { userId: number } | null,
  userId: number,
): "GRANT" | "ALREADY" | "NOT_ELIGIBLE" {
  if (!existing) return "GRANT";
  return existing.userId === userId ? "ALREADY" : "NOT_ELIGIBLE";
}
