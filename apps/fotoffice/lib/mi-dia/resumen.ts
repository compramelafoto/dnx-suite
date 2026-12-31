import { escaparHtml } from "../agentes/periodista/mensaje";

/**
 * El resumen de «Mi día» que le llega a cada persona por Telegram al empezar su horario. Módulo
 * PURO: decide si toca mandarlo y arma el texto (HTML de Telegram).
 */

/** Le toca si ese día trabaja, ya empezó su horario, todavía no terminó y no se le mandó hoy. */
export function leTocaResumen(
  h: { trabaja: boolean; inicioMin: number | null; finMin: number | null },
  minutoAhora: number,
  yaEnviadoHoy: boolean,
): boolean {
  if (!h.trabaja || yaEnviadoHoy || h.inicioMin === null || h.finMin === null) return false;
  return h.inicioMin <= minutoAhora && minutoAhora < h.finMin;
}

const contar = (n: number, singular: string, plural: string) => `${n} ${n === 1 ? singular : plural}`;

/**
 * «Buen día Sabi: hoy tenés 3 para aprobar y 6 tareas, 2 atrasadas.» y, abajo, el enlace a «Mi día».
 * Sin nada para aprobar ni tareas, no hay mensaje (null). El nombre y el enlace van escapados.
 */
export function textoResumen(p: { nombre: string; aprobar: number; tareas: number; atrasadas: number; enlace: string }): string | null {
  const partes: string[] = [];
  if (p.aprobar > 0) partes.push(`${p.aprobar} para aprobar`);
  if (p.tareas > 0) {
    const atrasadas = p.atrasadas > 0 ? `, ${contar(p.atrasadas, "atrasada", "atrasadas")}` : "";
    partes.push(`${contar(p.tareas, "tarea", "tareas")}${atrasadas}`);
  }
  if (partes.length === 0) return null;
  return `Buen día ${escaparHtml(p.nombre)}: hoy tenés ${partes.join(" y ")}.\n${escaparHtml(p.enlace)}`;
}
