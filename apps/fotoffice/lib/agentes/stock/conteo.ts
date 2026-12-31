/**
 * Reglas del conteo semanal de stock. Módulo PURO.
 */

import { diaDeSemana, hoyArgentina, sumarDias } from "../../equipo/fechas";

/** Copias que trae un rollo de ribbon de la Kodak 305. */
export const ROLLO_KODAK = 320;

const MAX_RENGLONES = 6;

/** Rollos sin abrir más lo que marca la impresora del rollo puesto, en copias. */
export function copiasKodak(rollos: number, copiasRolloPuesto: number): number {
  return rollos * ROLLO_KODAK + copiasRolloPuesto;
}

function cantidad(valor: number | null | undefined): number {
  const n = valor ?? 0;
  if (!Number.isInteger(n) || n < 0) {
    throw new RangeError(`Las cantidades contadas son enteros de cero en adelante: ${n}`);
  }
  return n;
}

/** Pasa lo que se cargó en un renglón del conteo a unidades de stock. */
export function unidadesContadas(detalle: {
  paquetes?: number;
  sueltos?: number;
  unidadesPorCompra?: number | null;
  rollos?: number;
  copias?: number;
  esKodak?: boolean;
}): number {
  const paquetes = cantidad(detalle.paquetes);
  const sueltos = cantidad(detalle.sueltos);
  const porCompra = cantidad(detalle.unidadesPorCompra);
  const rollos = cantidad(detalle.rollos);
  const copias = cantidad(detalle.copias);

  if (detalle.esKodak) return copiasKodak(rollos, copias);
  // Sin unidad de compra (0) no hay paquetes que multiplicar.
  return paquetes * porCompra + sueltos;
}

/** Más del 15 % del stock del sistema y al menos 10 unidades. */
export function esDiferenciaGrande(sistema: number, contado: number): boolean {
  const diferencia = Math.abs(contado - sistema);
  // En enteros, para que el 15 % justo no dependa del redondeo.
  return diferencia >= 10 && diferencia * 100 > Math.abs(sistema) * 15;
}

/**
 * Qué productos se cuentan esta semana, en orden de prioridad y hasta 6. Los de `siempre` y los
 * que tienen un faltante entran aunque no se hayan movido en 60 días; el resto, no.
 */
export function renglonesDelConteo(e: {
  siempre: string[];
  conFaltante: string[];
  conDiferenciaAnterior: string[];
  masMovidos: string[];
  conMovimiento60: Set<string>;
}): string[] {
  const seMovio = (id: string) => e.conMovimiento60.has(id);
  const enOrden = [
    ...e.siempre,
    ...e.conFaltante,
    ...e.conDiferenciaAnterior.filter(seMovio),
    ...e.masMovidos.filter(seMovio),
  ];
  return [...new Set(enOrden)].slice(0, MAX_RENGLONES);
}

/**
 * El lunes de la semana de `fecha` según la hora argentina, como medianoche UTC: es lo que
 * guarda una columna `@db.Date`.
 */
export function lunesDe(fecha: Date): Date {
  const hoy = hoyArgentina(fecha);
  return new Date(`${sumarDias(hoy, -diaDeSemana(hoy))}T00:00:00Z`);
}
