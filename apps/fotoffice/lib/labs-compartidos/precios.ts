import { calibrarMargenPct, precioSugeridoMinor } from "../precios-proveedor/margen";
import type { TramoRedondeo } from "../precios-proveedor/redondeo";

/**
 * Cálculo del botón «Actualizar mis precios». Módulo PURO, en centavos enteros.
 * Conserva la ganancia que el estudio tiene HOY (precio actual contra costo anterior).
 */

export type ProductoAfectado = {
  productId: string;
  nombre: string;
  precioMinor: number;
  costoAntesMinor: number | null;
  costoNuevoMinor: number;
  /** marginPct === null */
  precioAMano: boolean;
};

export type FilaActualizacion = {
  productId: string;
  nombre: string;
  gananciaPct: number;
  precioAntesMinor: number;
  precioNuevoMinor: number;
  tildado: boolean;
  motivo: "SUBE" | "BAJA" | "A_MANO";
};

export function armarActualizacion(productos: readonly ProductoAfectado[], tramos: readonly TramoRedondeo[]): FilaActualizacion[] {
  const filas: FilaActualizacion[] = [];
  for (const p of productos) {
    if (p.costoAntesMinor === null || p.costoAntesMinor <= 0) continue;
    if (p.costoNuevoMinor === p.costoAntesMinor) continue;
    const gananciaPct = calibrarMargenPct(p.precioMinor, p.costoAntesMinor);
    if (gananciaPct === null) continue;
    const sube = p.costoNuevoMinor > p.costoAntesMinor;
    const motivo = p.precioAMano ? "A_MANO" : sube ? "SUBE" : "BAJA";
    filas.push({
      productId: p.productId,
      nombre: p.nombre,
      gananciaPct,
      precioAntesMinor: p.precioMinor,
      precioNuevoMinor: precioSugeridoMinor(p.costoNuevoMinor, gananciaPct, tramos),
      tildado: motivo === "SUBE",
      motivo,
    });
  }
  return filas.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

/** La ganancia que le quedaría al precio actual con el costo nuevo. */
export function margenTrasCosto(precioMinor: number, costoNuevoMinor: number): number | null {
  return calibrarMargenPct(precioMinor, costoNuevoMinor);
}

/** Promedio simple de las variaciones de costo, redondeado a entero y con signo. */
export function resumirCambios(
  cambios: readonly { costoAntesMinor: number; costoNuevoMinor: number }[],
): { productos: number; promedioPct: number; sube: boolean } {
  const validos = cambios.filter((c) => c.costoAntesMinor > 0);
  if (validos.length === 0) return { productos: 0, promedioPct: 0, sube: false };
  const suma = validos.reduce((acc, c) => acc + ((c.costoNuevoMinor - c.costoAntesMinor) / c.costoAntesMinor) * 100, 0);
  const promedioPct = Math.round(suma / validos.length) || 0;
  return { productos: validos.length, promedioPct, sube: promedioPct > 0 };
}
