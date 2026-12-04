/** Validación de un bono o compensación cargado por el administrador (reglas puras). */
import { ADMIN_EARNED_TYPES, earnedExpiry, type AdminEarnedType } from "./config";
import type { CreditCurrency } from "./ledger";

/** Tope por carga, para que un error de tipeo no regale una fortuna. */
export const ADMIN_GRANT_MAX_MINOR: Record<CreditCurrency, number> = { ARS: 20_000_000, USD: 20_000 };

export type AdminGrantInput = { type?: unknown; amountMinor?: unknown; months?: unknown; note?: unknown };

export type AdminGrant = { type: AdminEarnedType; amountMinor: number; expiresAt: Date; note: string };

export function parseAdminGrant(
  body: AdminGrantInput,
  currency: CreditCurrency,
  now: Date,
): { ok: true; grant: AdminGrant } | { ok: false; error: string } {
  const type = String(body.type ?? "");
  if (!(ADMIN_EARNED_TYPES as readonly string[]).includes(type)) return { ok: false, error: "Elegí bono o compensación." };
  const amountMinor = Number(body.amountMinor);
  if (!Number.isInteger(amountMinor) || amountMinor <= 0) return { ok: false, error: "El monto tiene que ser mayor a cero." };
  if (amountMinor > ADMIN_GRANT_MAX_MINOR[currency]) return { ok: false, error: "El monto supera el tope por carga." };
  const months = body.months == null || body.months === "" ? 12 : Number(body.months);
  if (!Number.isInteger(months) || months < 1 || months > 24) return { ok: false, error: "El vencimiento va de 1 a 24 meses." };
  const note = typeof body.note === "string" ? body.note.trim() : "";
  if (note.length < 3) return { ok: false, error: "Escribí el motivo." };
  return { ok: true, grant: { type: type as AdminEarnedType, amountMinor, expiresAt: earnedExpiry(now, months), note } };
}
