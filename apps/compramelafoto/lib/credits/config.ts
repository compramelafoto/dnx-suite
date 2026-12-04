/** Configuración de la billetera de créditos (sin base de datos). */

/** Llave para mostrar la billetera en pesos a fotógrafos argentinos. Apagada por defecto. */
export const CREDITS_FLAG_ENV = "CLF_CREDITS_ENABLED";

export function creditsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const v = (env[CREDITS_FLAG_ENV] ?? "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "si" || v === "sí";
}

/** Meses que duran los créditos ganados (bonos, compensaciones, referidos). */
export const EARNED_DEFAULT_MONTHS = 12;

/** Fecha de vencimiento de un crédito ganado hoy: mismo día, `months` meses después. */
export function earnedExpiry(from: Date, months = EARNED_DEFAULT_MONTHS): Date {
  const d = new Date(from.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

/** Tipos que el administrador puede cargar a mano en el bolsillo de ganados. */
export const ADMIN_EARNED_TYPES = ["BONUS", "COMPENSATION"] as const;
export type AdminEarnedType = (typeof ADMIN_EARNED_TYPES)[number];
