/**
 * Escalera de seguimiento: qué paso toca hoy para una consulta con presupuesto enviado. Módulo PURO.
 *
 * Los días son "AAAA-MM-DD" en hora argentina. La escalera se agrupa por `versionId` del
 * presupuesto: una versión nueva la empieza de nuevo en el paso 1.
 */

import { sumarDias } from "@/lib/equipo/fechas";

export const DIAS_HACIA_ATRAS = 90;
export const DIAS_PASO1_VISTO = 2;
export const DIAS_PASO1_SIN_VER = 3;
export const DIAS_PASO2 = 4;
export const DIAS_PASO3 = 7;
export const DIAS_POSPONER = 7;
export const DIAS_PARA_VENCER = 7;

export type CasoSeguimiento = {
  versionId: string;
  /** Día argentino del envío de la versión vigente. */
  enviadoEl: string;
  /** Día argentino de la primera vista de esa versión. */
  primeraVista: string | null;
  /** Hubo ENTRANTE del cliente después del envío o del último seguimiento ENVIADO. */
  respondioDespues: boolean;
};
export type PasoAnterior = {
  id: string;
  versionId: string;
  paso: 1 | 2 | 3;
  estado: string;
  /** Día argentino en que se resolvió. */
  resueltaEn: string | null;
};
export type Decision = { accion: "PROPONER"; paso: 1 | 2 | 3 } | { accion: "NADA" };

/** Estados que dan por cumplido un paso. */
const RESUELTOS = new Set(["ENVIADA", "DESCARTADA", "POSPUESTA", "VENCIDA"]);

const NADA: Decision = { accion: "NADA" };

/** `PROPONER` el paso si ya pasaron `dias` desde `desde`. */
function siYaToca(paso: 1 | 2 | 3, desde: string | null, dias: number, hoy: string): Decision {
  return desde !== null && sumarDias(desde, dias) <= hoy ? { accion: "PROPONER", paso } : NADA;
}

export function decidir(caso: CasoSeguimiento, historial: PasoAnterior[], hoy: string): Decision {
  if (caso.respondioDespues) return NADA;

  const deLaVersion = historial.filter((p) => p.versionId === caso.versionId);
  if (deLaVersion.some((p) => p.estado === "PENDIENTE" || p.estado === "PERDIDA")) return NADA;

  // El último resuelto es el de mayor paso (y, si se repitiera, el resuelto más tarde).
  const ultimo = deLaVersion
    .filter((p) => RESUELTOS.has(p.estado))
    .sort((a, b) => b.paso - a.paso || (b.resueltaEn ?? "").localeCompare(a.resueltaEn ?? ""))[0];

  if (!ultimo) {
    return caso.primeraVista !== null
      ? siYaToca(1, caso.primeraVista, DIAS_PASO1_VISTO, hoy)
      : siYaToca(1, caso.enviadoEl, DIAS_PASO1_SIN_VER, hoy);
  }
  if (ultimo.paso === 1) return siYaToca(2, ultimo.resueltaEn, DIAS_PASO2, hoy);
  if (ultimo.paso === 2) return siYaToca(3, ultimo.resueltaEn, DIAS_PASO3, hoy);
  // El paso 3 se repite si se pidió «Seguir 7 días más» o si venció sin que nadie decidiera.
  return ultimo.estado === "POSPUESTA" || ultimo.estado === "VENCIDA" ? siYaToca(3, ultimo.resueltaEn, DIAS_POSPONER, hoy) : NADA;
}
