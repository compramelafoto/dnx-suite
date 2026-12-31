/** Avisos de vencimiento de créditos ganados (reglas puras). */
import { earnedLots, type CreditMovementLike } from "./ledger";

export const EXPIRY_WARNING_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Lotes ganados que todavía no vencieron pero vencen dentro de los próximos 30 días. */
export function planExpiryWarnings(
  movements: CreditMovementLike[],
  now: Date,
): Array<{ lotId: string; amountMinor: number; expiresAt: Date }> {
  const limit = now.getTime() + EXPIRY_WARNING_DAYS * DAY_MS;
  return earnedLots(movements)
    .filter((l) => l.expiresAt != null && l.expiresAt.getTime() > now.getTime() && l.expiresAt.getTime() <= limit)
    .map((l) => ({ lotId: l.id, amountMinor: l.remainingMinor, expiresAt: l.expiresAt as Date }));
}
