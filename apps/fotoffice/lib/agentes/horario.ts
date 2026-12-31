import { diaYMinuto } from "../equipo/fechas";

/** Los agentes molestan a alguien (un aviso, una propuesta nueva) sólo de 8:00 a 20:59, hora argentina. */
const DESDE_MINUTO = 8 * 60;
const HASTA_MINUTO = 21 * 60;

export function enHorarioDeAvisos(ahora: Date): boolean {
  const { minuto } = diaYMinuto(ahora);
  return minuto >= DESDE_MINUTO && minuto < HASTA_MINUTO;
}

/** Con menos que esto para que termine la corrida, ya no se le pide nada más a Claude. */
const MINIMO_PARA_REDACTAR_MS = 60_000;
/** Lo que una redacción deja libre antes del final de la corrida, para guardar, avisar y lo que sigue. */
const MARGEN_DE_CIERRE_MS = 30_000;

/** `limite`: el momento (ms) en que termina la corrida del cron; sin él, no hay apuro. */
export function hayTiempoParaRedactar(limite: number | undefined, ahoraMs: number): boolean {
  return limite === undefined || limite - ahoraMs >= MINIMO_PARA_REDACTAR_MS;
}

/** Hasta cuándo pueden durar las redacciones: su propio presupuesto, sin pasarse del final de la corrida. */
export function finDeRedaccion(limite: number | undefined, ahoraMs: number, presupuestoMs: number): number {
  return Math.min(ahoraMs + presupuestoMs, limite === undefined ? Infinity : limite - MARGEN_DE_CIERRE_MS);
}
