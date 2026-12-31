/**
 * Editar los renglones de un pedido ya tomado (pedido de Daniel, 18/12/2026, para Sabi y Cami): la
 * parte PURA, sin base y sin reloj. Ver `./editar-item.ts`.
 *
 * - El neto de un renglón sale de `calcularTotales` (cantidad × precio, menos su descuento propio).
 * - Los totales guardados se tocan sumando la diferencia, como los cargos (`./cargos-puro.ts`): un
 *   descuento global del pedido no se recalcula y el "ajuste por forma de pago" queda igual.
 * - El plan de cuotas: si el total sube, la diferencia va a una cuota nueva de hoy; si baja, se
 *   achican las cuotas que no están pagas, de la última a la primera. Lo ya cobrado nunca se toca:
 *   si el pedido quedaría valiendo menos de lo cobrado, no se puede (primero hay que anular un cobro).
 */

import type { ItemPresupuesto } from "@/lib/presupuestos/constantes";
import { calcularTotales } from "@/lib/presupuestos/totales";
import { PREFIJO_ITEM_CARGO } from "./cargos-puro";
import { aCentavos, desdeCentavos } from "./plan-cuotas";

export type Renglon = { bruto: number; descuento: number; neto: number };

type ParaNeto = Pick<ItemPresupuesto, "id" | "cantidad" | "precioUnitario" | "descuento" | "seccion">;

/** Bruto, descuento y neto del renglón (pesos con dos decimales). Un opcional cuenta igual acá. */
export function renglonDe(item: ParaNeto): Renglon {
  const t = calcularTotales([{ ...item, opcional: false }], null);
  return t.renglones[item.id] ?? { bruto: 0, descuento: 0, neto: 0 };
}

type Objeto = Record<string, unknown>;
const esObjeto = (v: unknown): v is Objeto => typeof v === "object" && v !== null && !Array.isArray(v);
const numeroFinito = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Los totales guardados con el renglón `itemId` cambiado de `antes` a `despues` (null = no estaba /
 * se quita). Sólo toca lo que ya es número: un pedido migrado con `totals` vacío sigue vacío.
 */
export function totalesConRenglon(
  totals: unknown,
  itemId: string,
  seccion: string | null,
  antes: Renglon | null,
  despues: Renglon | null,
): Objeto {
  const t: Objeto = esObjeto(totals) ? structuredClone(totals) : {};
  const d = (k: keyof Renglon) => aCentavos(despues?.[k] ?? 0) - aCentavos(antes?.[k] ?? 0);
  const sumar = (v: unknown, delta: number) => (numeroFinito(v) ? desdeCentavos(aCentavos(v) + delta) : v);
  t.subtotal = sumar(t.subtotal, d("bruto"));
  t.descuentoItems = sumar(t.descuentoItems, d("descuento"));
  t.total = sumar(t.total, d("neto"));
  if (esObjeto(t.renglones)) {
    if (despues) t.renglones[itemId] = { ...despues };
    else delete t.renglones[itemId];
  }
  if (Array.isArray(t.secciones)) {
    const secciones = t.secciones as Objeto[];
    const i = secciones.findIndex((s) => esObjeto(s) && (s.seccion ?? null) === seccion);
    if (i >= 0) secciones[i] = { ...secciones[i], subtotal: sumar(secciones[i]!.subtotal, d("neto")) };
    else if (d("neto") > 0) secciones.push({ seccion, subtotal: desdeCentavos(d("neto")), opcionales: 0 });
  }
  return t;
}

/** ¿Se puede editar este renglón desde la ficha? Los cargos tienen su propio camino y los opcionales no se compraron. */
export function esRenglonEditable(item: unknown): boolean {
  if (!esObjeto(item) || typeof item.id !== "string") return false;
  if (item.id.startsWith(PREFIJO_ITEM_CARGO)) return false;
  return item.opcional !== true;
}

// --- El plan de cuotas cuando el total BAJA ----------------------------------------------------

export type CuotaParaBajar = {
  id: string;
  position: number;
  /** Centavos. */
  montoMinor: number;
  /** Lo cobrado vigente imputado a la cuota (centavos). */
  imputadoMinor: number;
  /** Tiene alguna imputación, aunque sea de un cobro anulado: no se puede borrar (la FK lo frena). */
  conImputaciones: boolean;
};

export type CambioDeCuota = { id: string; montoMinor: number } | { id: string; borrar: true };

/**
 * Cómo achicar el plan en `bajaMinor` centavos: de la última cuota a la primera, cada una baja hasta
 * lo que ya tiene cobrado. Una que queda en cero se borra, salvo que tenga imputaciones (anuladas):
 * ésa no se toca. Las `intocables` (las cuotas de los cargos extra) tampoco. Devuelve null si no
 * alcanza: lo cobrado ya pasa el total nuevo.
 */
export function repartirBaja(
  cuotas: readonly CuotaParaBajar[],
  bajaMinor: number,
  intocables: ReadonlySet<string> = new Set(),
): CambioDeCuota[] | null {
  let falta = bajaMinor;
  const cambios: CambioDeCuota[] = [];
  for (const c of [...cuotas].sort((a, b) => b.position - a.position)) {
    if (falta <= 0) break;
    if (intocables.has(c.id)) continue;
    const libre = Math.max(0, c.montoMinor - c.imputadoMinor);
    if (libre === 0) continue;
    const baja = Math.min(libre, falta);
    const nuevo = c.montoMinor - baja;
    if (nuevo === 0) {
      if (c.conImputaciones) continue;
      cambios.push({ id: c.id, borrar: true });
    } else {
      cambios.push({ id: c.id, montoMinor: nuevo });
    }
    falta -= baja;
  }
  return falta > 0 ? null : cambios;
}
