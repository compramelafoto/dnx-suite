import { esFechaValida } from "../../equipo/fechas";

/**
 * Qué evento es un trabajo, por su nombre, y cuándo toca saludar. Módulo PURO.
 *
 * - XV: «XV», un 15 suelto o «quince». El 15 no cuenta dentro de otro número o de una fecha
 *   («15/03», «15 de noviembre») ni como hora («15:00»).
 * - Boda: «boda», «casamiento», «civil» o «aniversario».
 * Si tiene las dos cosas, gana XV. Lo demás no se saluda solo (sigue con su tarea a mano).
 */

export type TipoSaludo = "BODA" | "XV";

/** Los trabajos que saluda el agente viven en los circuitos cuyo nombre tiene esta palabra. */
export const PALABRA_CIRCUITO_DE_EVENTOS = "evento";

const sinTildes = (texto: string) => texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const MESES = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre";
const QUINCE_SUELTO = new RegExp(`(?<![\\d/.-])15(?![\\d/.-])(?!\\s*:)(?!\\s+de\\s+(?:${MESES})\\b)`);
const ES_XV = [/\bxv\b/, QUINCE_SUELTO, /quince/];
const ES_BODA = [/\bboda/, /casamiento/, /\bcivil\b/, /aniversario/];

export function clasificarEvento(nombre: string): TipoSaludo | null {
  const texto = sinTildes(nombre);
  if (ES_XV.some((r) => r.test(texto))) return "XV";
  if (ES_BODA.some((r) => r.test(texto))) return "BODA";
  return null;
}

/** El mismo día y mes en ese año ("AAAA-MM-DD"); el 29/02 cae el 28/02 en los años comunes. */
export function fechaDelSaludo(fechaEvento: string, anio: number): string {
  const exacta = `${anio}-${fechaEvento.slice(5, 10)}`;
  return esFechaValida(exacta) ? exacta : `${anio}-02-28`;
}

/** Boda: los años de casados. XV: los años que cumple (15 más los que pasaron). */
export function numeroDelSaludo(tipo: TipoSaludo, fechaEvento: string, anio: number): number {
  const pasados = anio - Number(fechaEvento.slice(0, 4));
  return tipo === "XV" ? 15 + pasados : pasados;
}
