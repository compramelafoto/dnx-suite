/**
 * ¿Le mandamos otro correo de «encontramos tus fotos» a alguien que ya avisamos?
 *
 * Antes era una sola vez para siempre. En la playa la misma persona vuelve otros días y le
 * sacan fotos nuevas: si no le avisamos, no se entera. Regla: un aviso por tanda, con al menos
 * `REAVISO_HORAS` entre uno y otro, así las fotos de un mismo día no le llenan la casilla.
 */
export const REAVISO_HORAS = 12;

export function corresponderAviso(lastNotifiedAt: Date | null | undefined, now = new Date()): boolean {
  if (!lastNotifiedAt) return true;
  return now.getTime() - lastNotifiedAt.getTime() >= REAVISO_HORAS * 3_600_000;
}
