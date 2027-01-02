/**
 * Escalera de cobranza: qué paso le toca hoy a un pedido con cuotas vencidas. Módulo PURO.
 *
 * Los días son "AAAA-MM-DD" en hora argentina. La escalera se agrupa por `vencimientoBase` (el
 * vencimiento más viejo entre las cuotas reclamables): si cambia, empieza de nuevo en el paso 1.
 */

import { sumarDias } from "@/lib/equipo/fechas";
import { aCentavos, desdeCentavos } from "@/lib/pedidos/plan-cuotas";

export type CuotaParaCobrar = { id: string; dueDate: string; saldo: number; esCargo: boolean };
export type PasoAnterior = {
  id: string;
  paso: 1 | 2 | 3;
  vencimientoBase: string;
  estado: string;
  /** Día argentino en que se resolvió. */
  resueltaEn: string | null;
  avisoDaniel: boolean;
};
export type Decision =
  | { accion: "PROPONER"; paso: 1 | 2 | 3; vencimientoBase: string; cuotaIds: string[]; montoArs: number }
  | { accion: "AVISAR_DANIEL"; cobranzaId: string }
  | { accion: "NADA" };

export const DIAS_ENTRE_PASOS = 7;
export const DIAS_HACIA_ATRAS = 90;
/**
 * Días que se espera después del vencimiento (o de la fecha de retiro) antes del primer reclamo:
 * muchos pagan en esos días y un reclamo al día siguiente cae mal (30/12/2026 Cami descartó los 8).
 */
export const DIAS_DE_GRACIA = 3;

/** Estados que dan por cumplido un paso y habilitan el siguiente. */
const RESUELTOS = new Set(["ENVIADA", "DESCARTADA", "VENCIDA"]);

/**
 * Las cuotas que se pueden reclamar hoy, de la más vieja a la más nueva. `noAntesDe`: la fecha de
 * retiro de un pedido que se paga al retirar (antes de esa fecha más los días de espera, nada).
 */
export function cuotasReclamables(cuotas: CuotaParaCobrar[], hoy: string, noAntesDe: string | null = null): CuotaParaCobrar[] {
  const desde = sumarDias(hoy, -DIAS_HACIA_ATRAS);
  const reclamableDesde = (c: CuotaParaCobrar) => sumarDias(noAntesDe && noAntesDe > c.dueDate ? noAntesDe : c.dueDate, DIAS_DE_GRACIA);
  return cuotas
    .filter((c) => c.saldo > 0 && !c.esCargo && c.dueDate >= desde && reclamableDesde(c) <= hoy)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));
}

export function decidir(cuotas: CuotaParaCobrar[], historial: PasoAnterior[], hoy: string, noAntesDe: string | null = null): Decision {
  const reclamables = cuotasReclamables(cuotas, hoy, noAntesDe);
  if (reclamables.length === 0) return { accion: "NADA" };

  const vencimientoBase = reclamables[0].dueDate;
  const deLaBase = historial.filter((p) => p.vencimientoBase === vencimientoBase);
  if (deLaBase.some((p) => p.estado === "PENDIENTE")) return { accion: "NADA" };

  // El último resuelto es el de mayor paso (y, si se repitiera, el resuelto más tarde).
  const ultimo = deLaBase
    .filter((p) => RESUELTOS.has(p.estado))
    .sort((a, b) => b.paso - a.paso || (b.resueltaEn ?? "").localeCompare(a.resueltaEn ?? ""))[0];

  if (ultimo) {
    const toca = ultimo.resueltaEn !== null && sumarDias(ultimo.resueltaEn, DIAS_ENTRE_PASOS) <= hoy;
    if (!toca) return { accion: "NADA" };
    if (ultimo.paso === 3) {
      const avisado = deLaBase.some((p) => p.avisoDaniel);
      return avisado ? { accion: "NADA" } : { accion: "AVISAR_DANIEL", cobranzaId: ultimo.id };
    }
  }

  return {
    accion: "PROPONER",
    paso: ultimo ? ((ultimo.paso + 1) as 2 | 3) : 1,
    vencimientoBase,
    cuotaIds: reclamables.map((c) => c.id),
    montoArs: desdeCentavos(reclamables.reduce((total, c) => total + aCentavos(c.saldo), 0)),
  };
}
