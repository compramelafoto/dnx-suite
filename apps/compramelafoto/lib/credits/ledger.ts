/**
 * Billetera de créditos de CLF: reglas puras (sin base de datos).
 * Diseño: docs/superpowers/specs/2026-12-04-clf-creditos-etapa-1-billetera-design.md
 *
 * - Una billetera por fotógrafo, en UNA moneda: ARS (Argentina o sin país) o USD (resto).
 * - Montos en centavos (`amountMinor`), con signo: + acredita, − descuenta.
 * - Dos bolsillos: PURCHASED (comprados, no vencen) y EARNED (ganados, pueden vencer).
 * - Los créditos NUNCA se convierten en dinero: no hay tipo de movimiento de retiro.
 */

export type CreditCurrency = "ARS" | "USD";
export type CreditBucket = "PURCHASED" | "EARNED";
export type CreditMovementType =
  | "PURCHASE"
  | "ADVANCE"
  | "ADVANCE_REPAID"
  | "ADVANCE_GIFTED"
  | "COMMISSION"
  | "SERVICE"
  | "REFERRAL"
  | "BONUS"
  | "COMPENSATION"
  | "EXPIRATION"
  | "REFUND"
  | "COMMISSION_REFUND"
  | "ADJUSTMENT";

export type CreditMovementLike = {
  id?: string;
  currency: string;
  amountMinor: number;
  bucket: string;
  type: string;
  expiresAt: Date | null;
  createdAt: Date;
  note: string | null;
};

export class CreditCurrencyMismatchError extends Error {
  constructor(expected: string, got: string) {
    super(`La billetera es en ${expected} y llegó un movimiento en ${got}.`);
    this.name = "CreditCurrencyMismatchError";
  }
}

/** Argentina o sin país → pesos; cualquier otro país → dólares. */
export function walletCurrencyFor(countryCode: string | null | undefined): CreditCurrency {
  const cc = (countryCode ?? "").trim().toUpperCase();
  return cc === "" || cc === "AR" ? "ARS" : "USD";
}

/** Monto devuelto del adelanto, guardado en la nota de ADVANCE_REPAID (mismo formato que el piloto). */
export function repaidFromNote(note: string | null): number {
  if (!note) return 0;
  try {
    const parsed = JSON.parse(note) as { repaidUsdCents?: unknown; repaidMinor?: unknown };
    const n = Number(parsed.repaidMinor ?? parsed.repaidUsdCents);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
  } catch {
    return 0;
  }
}

function assertCurrency(movements: CreditMovementLike[], currency: CreditCurrency) {
  for (const m of movements) {
    if (m.currency !== currency) throw new CreditCurrencyMismatchError(currency, m.currency);
  }
}

export type CreditBalance = {
  currency: CreditCurrency;
  /** Saldo total (puede ser negativo si una venta en curso pasó el límite). */
  balanceMinor: number;
  /** Lo que queda de cada bolsillo (nunca negativo). */
  purchasedMinor: number;
  earnedMinor: number;
  /** Adelanto prestado que todavía no se devolvió. */
  advanceDebtMinor: number;
};

/**
 * Saldo, bolsillos y deuda de adelanto. Con los movimientos del piloto da el mismo saldo y la
 * misma deuda que `computeWallet` de `lib/international/wallet.ts`.
 *
 * Bolsillos: los ganados positivos que no vencieron forman el bolsillo de ganados; todos los
 * consumos (negativos) se descuentan primero de ganados y después de comprados, como `planSpend`.
 * Lo que no alcanza a cubrir ninguno queda como saldo negativo.
 */
export function computeBalance(
  movements: CreditMovementLike[],
  currency: CreditCurrency,
): CreditBalance {
  assertCurrency(movements, currency);
  let balance = 0;
  let debt = 0;
  let earnedIn = 0;
  let purchasedIn = 0;
  let out = 0;
  for (const m of movements) {
    balance += m.amountMinor;
    if (m.type === "ADVANCE") debt += m.amountMinor;
    if (m.type === "ADVANCE_REPAID" || m.type === "ADVANCE_GIFTED") debt -= repaidFromNote(m.note);
    if (m.amountMinor > 0) {
      if (m.bucket === "EARNED") earnedIn += m.amountMinor;
      else purchasedIn += m.amountMinor;
    } else {
      out += -m.amountMinor;
    }
  }
  const fromEarned = Math.min(earnedIn, out);
  const fromPurchased = Math.min(purchasedIn, out - fromEarned);
  return {
    currency,
    balanceMinor: balance,
    earnedMinor: earnedIn - fromEarned,
    purchasedMinor: purchasedIn - fromPurchased,
    advanceDebtMinor: Math.max(0, debt),
  };
}

export type EarnedLot = { id: string; remainingMinor: number; expiresAt: Date | null; createdAt: Date };

/**
 * Lotes de créditos ganados con lo que les queda, consumidos en orden "vence antes primero".
 * Los consumos se aplican en ese orden; un lote vencido ya tiene su movimiento EXPIRATION.
 */
export function earnedLots(movements: CreditMovementLike[]): EarnedLot[] {
  const lots: EarnedLot[] = movements
    .filter((m) => m.bucket === "EARNED" && m.amountMinor > 0)
    .map((m, i) => ({
      id: m.id ?? `lote-${i}`,
      remainingMinor: m.amountMinor,
      expiresAt: m.expiresAt,
      createdAt: m.createdAt,
    }))
    .sort(byExpiry);
  let out = movements.filter((m) => m.amountMinor < 0).reduce((a, m) => a - m.amountMinor, 0);
  for (const lot of lots) {
    if (out <= 0) break;
    const used = Math.min(lot.remainingMinor, out);
    lot.remainingMinor -= used;
    out -= used;
  }
  return lots.filter((l) => l.remainingMinor > 0);
}

function byExpiry(a: EarnedLot, b: EarnedLot): number {
  const ax = a.expiresAt ? a.expiresAt.getTime() : Number.POSITIVE_INFINITY;
  const bx = b.expiresAt ? b.expiresAt.getTime() : Number.POSITIVE_INFINITY;
  if (ax !== bx) return ax - bx;
  return a.createdAt.getTime() - b.createdAt.getTime();
}

/**
 * Créditos ganados que vencieron (a `now`) y no se usaron: uno por lote, con el monto a descontar.
 * El movimiento EXPIRATION que se cree con esto va con `bucket: "EARNED"` y monto negativo.
 */
export function planExpirations(
  movements: CreditMovementLike[],
  now: Date,
): Array<{ lotId: string; amountMinor: number }> {
  return earnedLots(movements)
    .filter((l) => l.expiresAt != null && l.expiresAt.getTime() <= now.getTime())
    .map((l) => ({ lotId: l.id, amountMinor: -l.remainingMinor }));
}

/** ¿Alcanza el saldo para un servicio? Los servicios nunca usan el adelanto ni dejan saldo negativo. */
export function canAffordService(balance: CreditBalance, priceMinor: number): boolean {
  return priceMinor > 0 && balance.balanceMinor - balance.advanceDebtMinor >= priceMinor;
}
