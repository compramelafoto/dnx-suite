/**
 * Paquete «Fiesta + Fotos a Elección» (decisiones de Daniel, 26/12/2026). Módulo PURO.
 *
 * - Se paga en UN solo pago, sin el descuento por contado ni las cuotas del resto de las cotizaciones.
 * - El plazo para pagar es el vencimiento de la cotización: el 15/01/2027. Las que salgan después de
 *   esa fecha vencen con la validez de siempre.
 * - Todas las fotos de la fiesta juntas: lo que falta para llegar al «Extra Base», más la inflación
 *   estimada hasta la fecha del evento.
 */
import { mesesCompletos } from "@/lib/pedidos/plan-cuotas";
import type { CuantoCobroPaymentOptionsInput } from "@/lib/pedidos/opciones-pago";

/** La opción de la propuesta modelo y el nombre de su único ítem (así se la reconoce en una cotización). */
export const ID_FIESTA_ELECCION = "fiesta-eleccion";
export const NOMBRE_FIESTA_ELECCION = "Fiesta + Fotos a Elección";
export const ITEM_FIESTA_ELECCION = "Cobertura de la fiesta + 40 fotos digitales en máxima calidad a elección";
/** El paquete con el que se compara para calcular todas las fotos. */
export const NOMBRE_PAQUETE_BASE = "Extra Base";

/** Lo que trae el paquete y lo que sale cada foto de más, en pesos (lo que explica la página del QR). */
export const FOTOS_INCLUIDAS = 40;
export const PRECIO_FOTO_EXTRA = 10_000;

/** Último día para pagar ("aaaa-mm-dd"). */
export const VENCE_FIESTA_ELECCION = "2027-01-15";

/**
 * Inflación mensual estimada (%): 23,2 % para todo 2027 según la encuesta de expectativas del Banco
 * Central (REM) publicada en diciembre de 2026. Hay que actualizarla cuando cambie la expectativa.
 */
export const INFLACION_MENSUAL_ESTIMADA = 1.75;
const REDONDEO = 1000;

export const PAGO_FIESTA_ELECCION: CuantoCobroPaymentOptionsInput = {
  cashEnabled: true,
  cashDiscountPercent: "0",
  cashCommercialNote: "Un solo pago, hasta el vencimiento de esta cotización",
  installmentPlans: [],
};

export function esFiestaEleccion(items: readonly { nombre: string; opcional?: boolean }[]): boolean {
  return items.some((i) => i.nombre.trim() === ITEM_FIESTA_ELECCION);
}

/** El vencimiento propio del paquete, o null si ese día ya pasó. `hoy`: "aaaa-mm-dd" de Argentina. */
export function vencimientoFiestaEleccion(hoy: string): Date | null {
  return hoy <= VENCE_FIESTA_ELECCION ? new Date(`${VENCE_FIESTA_ELECCION}T00:00:00.000Z`) : null;
}

/**
 * Todas las fotos de la fiesta, en pesos: (base − paquete) × (1 + inflación)^meses completos hasta el
 * evento, redondeado a $1.000. null si falta algún precio o el evento ya pasó.
 */
export function precioTodasLasFotos(d: { base: number; paquete: number; hoy: string; fechaEvento: string }): number | null {
  const diferencia = d.base - d.paquete;
  if (!Number.isFinite(diferencia) || !(d.paquete > 0) || diferencia <= 0 || d.fechaEvento < d.hoy) return null;
  const meses = mesesCompletos(d.hoy, d.fechaEvento);
  return Math.round((diferencia * (1 + INFLACION_MENSUAL_ESTIMADA / 100) ** meses) / REDONDEO) * REDONDEO;
}
