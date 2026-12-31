import { prisma } from "@/lib/prisma";
import { isInternationalCountry, type CountryCode } from "./countries";
import { isIntlPilotUser, pilotOpenToAll, PILOT_ENV_VAR } from "./pilot";

/**
 * Regla pura: ¿este fotógrafo usa el saldo en dólares?
 * Con la lista de números, sólo los anotados (pueden ser de cualquier país, para pruebas).
 * Con «todos», sólo los de un país distinto de Argentina: a un argentino nunca se le
 * muestra ni se le cobra el saldo en dólares.
 */
export function usesIntlWallet(
  userId: number | null | undefined,
  countryCode: string | null | undefined,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (!isIntlPilotUser(userId, env)) return false;
  if (!pilotOpenToAll(env[PILOT_ENV_VAR])) return true;
  return isInternationalCountry((countryCode ?? null) as CountryCode | null);
}

/** Igual que `usesIntlWallet`, leyendo el país del fotógrafo. */
export async function userUsesIntlWallet(userId: number | null | undefined): Promise<boolean> {
  if (userId == null || !isIntlPilotUser(userId)) return false;
  if (!pilotOpenToAll(process.env[PILOT_ENV_VAR])) return true;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { countryCode: true } });
  return usesIntlWallet(userId, user?.countryCode ?? null);
}
