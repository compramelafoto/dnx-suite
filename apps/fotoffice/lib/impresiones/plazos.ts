import { eventDayType } from "@repo/cuanto-cobro-core";
import { diaEnBuenosAires } from "@/lib/presupuestos/estados";
import { nombreDelPlazo, type Plazo } from "./catalogo-copias";
import { sumarDiasHabiles } from "./dias-habiles";

/**
 * Fecha que se le promete al cliente según el plazo (spec 2026-10-28 §2). Módulo PURO.
 * - INSTANTANEA: hoy (se imprime en el estudio).
 * - MANANA: el siguiente día hábil (sale al toque al laboratorio y se retira con un viaje especial).
 * - SEMANA: el estudio retira del laboratorio martes y viernes al mediodía y entrega esa tarde; se
 *   promete el primer martes o viernes no feriado cuyo mediodía quede al menos 48 h después del pago.
 * Las ampliaciones (más grandes que 15x21) van aparte: ver `Entrega`.
 */

const MARTES = 2;
const VIERNES = 5;
const ANTICIPACION_MS = 48 * 3_600_000;

function esDiaDeRetiro(ymd: string): boolean {
  const dia = new Date(`${ymd}T12:00:00Z`).getUTCDay();
  if (dia !== MARTES && dia !== VIERNES) return false;
  const info = eventDayType(ymd);
  return !(info && (info.nonWorkingDay || info.dayType === "holiday"));
}

export function fechaPorPlazo(plazo: Plazo, pagado: Date): string {
  const hoy = diaEnBuenosAires(pagado);
  if (plazo === "INSTANTANEA") return hoy;
  if (plazo === "MANANA") return sumarDiasHabiles(hoy, 1);
  const d = new Date(`${hoy}T12:00:00Z`);
  for (let i = 0; i < 31; i++) {
    const ymd = d.toISOString().slice(0, 10);
    const mediodia = new Date(`${ymd}T12:00:00-03:00`);
    if (esDiaDeRetiro(ymd) && mediodia.getTime() - pagado.getTime() >= ANTICIPACION_MS) return ymd;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return sumarDiasHabiles(hoy, 5);
}

/**
 * Ampliaciones e impresiones en plotter (más grandes que 15x21): se entregan en 3 días hábiles, sea
 * cual sea el plazo de su precio (el precio es el del producto "para mañana"). Decisión de Daniel,
 * 09/12/2026.
 */
export const DIAS_HABILES_AMPLIACION = 3;

/** Lo que define la fecha de entrega: el plazo de la copia, o "AMPLIACION" para lo más grande que 15x21. */
export type Entrega = Plazo | "AMPLIACION";

export function esAmpliacion(ancho: number, alto: number): boolean {
  if (!(ancho > 0) || !(alto > 0)) return false;
  return Math.min(ancho, alto) > 15 || Math.max(ancho, alto) > 21;
}

/** "20x30" → true; "15x21" o "13x18" → false. */
export function medidaEsAmpliacion(medida: string): boolean {
  const m = medida.trim().match(/^(\d{1,3}(?:[.,]\d+)?)\s*x\s*(\d{1,3}(?:[.,]\d+)?)$/i);
  return m !== null && esAmpliacion(Number(m[1].replace(",", ".")), Number(m[2].replace(",", ".")));
}

export function entregaDe(plazo: Plazo, ampliacion: boolean): Entrega {
  return ampliacion ? "AMPLIACION" : plazo;
}

export function fechaDeEntrega(entrega: Entrega, pagado: Date): string {
  if (entrega === "AMPLIACION") return sumarDiasHabiles(diaEnBuenosAires(pagado), DIAS_HABILES_AMPLIACION);
  return fechaPorPlazo(entrega, pagado);
}

export function nombreDeEntrega(entrega: Entrega): string {
  return entrega === "AMPLIACION" ? "en 3 días hábiles" : nombreDelPlazo(entrega);
}
