/**
 * Reglas puras de los lotes escolares que van al laboratorio (sin Prisma, para poder probarlas): qué
 * se guarda de cada trabajo en el `resumen` de su fila y cómo se lee el formato elegido.
 */

import type { FormatoEscolar } from "./correos";

export const FORMATO_POR_DEFECTO: FormatoEscolar = "JPG";

export function esFormatoEscolar(v: unknown): v is FormatoEscolar {
  return v === "JPG" || v === "PDF";
}

export type TipoDeTrabajo = "LIBRITO" | "COPIAS";

/**
 * El `resumen` de la fila de un trabajo escolar. El laboratorio ve el alumno y su curso (nunca el
 * correo ni el teléfono de la familia). El formato va en cada fila porque el lote no tiene columna
 * para él: todas las filas de un lote llevan el mismo.
 */
export function resumenEscolar(
  t: { alumno: string; curso: string; colegio: string },
  tipo: TipoDeTrabajo,
  formato: FormatoEscolar,
) {
  return {
    cliente: t.alumno.trim() || "Sin nombre",
    album: [t.curso.trim(), t.colegio.trim()].filter(Boolean).join(" · "),
    trabajo: tipo === "LIBRITO" ? "Librito" : "Copias sueltas",
    formato,
    copias: [],
  };
}

/** El formato de un lote escolar, leído de sus filas (JPG si ninguna lo dice). */
export function formatoDelLote(resumenes: readonly unknown[]): FormatoEscolar {
  for (const r of resumenes) {
    const f = r && typeof r === "object" && !Array.isArray(r) ? (r as Record<string, unknown>).formato : null;
    if (esFormatoEscolar(f)) return f;
  }
  return FORMATO_POR_DEFECTO;
}

/** «Librito» o «Copias sueltas», leído del resumen de la fila. */
export function trabajoDelResumen(r: unknown): string {
  const t = r && typeof r === "object" && !Array.isArray(r) ? (r as Record<string, unknown>).trabajo : null;
  return typeof t === "string" && t.trim() ? t.trim() : "";
}
