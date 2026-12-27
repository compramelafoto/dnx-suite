import { diaYMinuto } from "../equipo/fechas";

/** Los agentes molestan a alguien (un aviso, una propuesta nueva) sólo de 8:00 a 20:59, hora argentina. */
const DESDE_MINUTO = 8 * 60;
const HASTA_MINUTO = 21 * 60;

export function enHorarioDeAvisos(ahora: Date): boolean {
  const { minuto } = diaYMinuto(ahora);
  return minuto >= DESDE_MINUTO && minuto < HASTA_MINUTO;
}
