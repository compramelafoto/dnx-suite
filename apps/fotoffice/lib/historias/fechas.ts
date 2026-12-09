import { horaDeExif } from "./nocturna";
import type { TipoEvento } from "./tipo-evento";

/**
 * Fecha real de un evento, deducida de la hora de cámara (EXIF) de sus fotos. La fecha del
 * proyecto no sirve: muchas veces es la de creación o entrega. La hora se toma tal cual la
 * guardó la cámara (es hora argentina); nunca se convierte de zona.
 */

export type Toma = { fecha: string; hora: number };

export type FechasCalculadas = {
  fechaEvento: string;
  pasoMedianoche: boolean;
  fechaFestejo: string;
  revisar: boolean;
};

/** Antes de esta hora una foto se considera de la madrugada del día anterior (misma regla que `nocturna`). */
const HORA_MADRUGADA_HASTA = 7;

const RE_FECHA = /^(\d{4})[:-](\d{2})[:-](\d{2})[ T]/;

function aMs(fecha: string): number {
  return Date.parse(`${fecha}T00:00:00Z`);
}

function sumarDias(fecha: string, dias: number): string {
  return new Date(aMs(fecha) + dias * 86_400_000).toISOString().slice(0, 10);
}

/** "2025:03:08 23:41:02" (o ISO) → { fecha: "2025-03-08", hora: 23 }. null si falta o es imposible. */
export function tomaDesdeExif(texto: string | undefined | null): Toma | null {
  const m = RE_FECHA.exec(texto ?? "");
  const hora = horaDeExif(texto);
  if (!m || hora === null) return null;
  const fecha = `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(`${fecha}T00:00:00Z`);
  // `Date` corre las fechas imposibles (30 de febrero → 2 de marzo): si no vuelve igual, se descarta.
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== fecha) return null;
  return { fecha, hora };
}

export function calcularFechas(tomas: Toma[], tipo: "XV" | "BODA", anioGaleria: number | null): FechasCalculadas | null {
  const dia = tomas.filter((t) => t.hora >= HORA_MADRUGADA_HASTA);
  if (dia.length === 0) return null;

  const cuenta = new Map<string, number>();
  for (const t of dia) cuenta.set(t.fecha, (cuenta.get(t.fecha) ?? 0) + 1);
  // Más frecuente; si empatan, el más temprano.
  const [fechaEvento] = [...cuenta.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]!;

  const siguiente = sumarDias(fechaEvento, 1);
  const pasoMedianoche = tomas.some((t) => t.fecha === siguiente && t.hora < HORA_MADRUGADA_HASTA);
  const fechaFestejo = tipo === "XV" && pasoMedianoche ? siguiente : fechaEvento;

  const dias = tomas.map((t) => aMs(t.fecha));
  const abarcan = (Math.max(...dias) - Math.min(...dias)) / 86_400_000 + 1;
  const anioRaro = anioGaleria !== null && Math.abs(Number(fechaEvento.slice(0, 4)) - anioGaleria) > 1;

  return { fechaEvento, pasoMedianoche, fechaFestejo, revisar: abarcan > 2 || anioRaro };
}

const RE_NO_FIESTA = /sesi[oó]n|\bpre\b|previa|\bpre[- ]?(boda|xv|quince)|book/i;

/** XV o BODA que es la fiesta en sí (no la sesión, la previa ni el book). */
export function esFiesta(nombreGaleria: string, tipo: TipoEvento): boolean {
  return (tipo === "XV" || tipo === "BODA") && !RE_NO_FIESTA.test(nombreGaleria ?? "");
}

/** `n` elementos repartidos parejo a lo largo de `xs`, siempre con el primero y el último. */
export function muestraRepartida<T>(xs: readonly T[], n: number): T[] {
  if (xs.length <= n) return [...xs];
  if (n <= 1) return xs.slice(0, Math.max(n, 0));
  return Array.from({ length: n }, (_, i) => xs[Math.round((i * (xs.length - 1)) / (n - 1))]!);
}
