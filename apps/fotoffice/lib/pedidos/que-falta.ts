/**
 * «Qué falta» y «Para cuándo» de la lista de Pedidos: lo que hay que hacer con cada pedido, dicho
 * en palabras, con lo que ya existe (estado, saldo y los proyectos del pedido). Módulo PURO.
 */

import type { EstadoPedido } from "./constantes";
import { pesosPedido } from "./pantalla";

/** Los proyectos de un pedido: los abiertos (con su etapa) y cuántos están cerrados. */
export type TrabajosDelPedido = {
  abiertos: { etapa: string | null; suspendido: boolean }[];
  cerrados: number;
};

export type TonoQueFalta = "neutro" | "trabajo" | "alerta" | "peligro" | "listo";
export type QueFalta = { texto: string; tono: TonoQueFalta; detalle: string | null };

/**
 * Lo que falta con un pedido. `trabajos` null = no se pueden mirar los proyectos (sin «Ver» en
 * Proyectos o el módulo apagado): entonces sólo cuenta el dinero.
 */
export function queFalta(
  p: { estado: EstadoPedido; aCobrar: number; vencido: number },
  trabajos: TrabajosDelPedido | null,
): QueFalta {
  const falta = p.aCobrar > 0 ? `Falta cobrar ${pesosPedido(p.aCobrar)}` : null;
  const tonoCobro: TonoQueFalta = p.vencido > 0 ? "peligro" : "alerta";
  if (p.estado === "CANCELADO") return { texto: "Cancelado", tono: "neutro", detalle: null };
  if (p.estado === "COMPLETADO") return falta ? { texto: falta, tono: tonoCobro, detalle: null } : { texto: "Terminado", tono: "listo", detalle: null };

  const abiertos = trabajos?.abiertos ?? [];
  if (abiertos.length > 0) {
    if (abiertos.every((a) => a.suspendido)) return { texto: "Suspendido", tono: "alerta", detalle: falta };
    const enCurso = abiertos.filter((a) => !a.suspendido);
    const texto =
      enCurso.length > 1 ? `${enCurso.length} trabajos en producción` : enCurso[0]!.etapa ? `En producción: ${enCurso[0]!.etapa}` : "En producción";
    return { texto, tono: "trabajo", detalle: falta };
  }
  if (falta) return { texto: falta, tono: tonoCobro, detalle: null };
  if (trabajos === null) return { texto: "Cobrado", tono: "listo", detalle: null };
  if (trabajos.cerrados > 0) return { texto: "Listo para cerrar", tono: "listo", detalle: null };
  return { texto: "Sin trabajos cargados", tono: "neutro", detalle: null };
}

export type ParaCuando = { fecha: string; detalle: string | null; tono: "neutro" | "hoy" | "atrasado" };

/** Día siguiente de un "aaaa-mm-dd", en calendario (sin husos). */
function manana(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + 1)).toISOString().slice(0, 10);
}

/**
 * Para cuándo es el pedido: «Hoy», «Mañana» o dd/mm/aaaa, y debajo qué es (entrega, nombre del
 * evento). Atrasado sólo si la fecha pasó y el pedido sigue abierto. `hoy` es "aaaa-mm-dd" de Argentina.
 */
export function paraCuando(fecha: string | null, etiqueta: string | null, estado: EstadoPedido, hoy: string): ParaCuando {
  const que = etiqueta?.trim() || null;
  if (!fecha) return { fecha: "Sin fecha", detalle: que, tono: "neutro" };
  const abierto = estado === "CONFIRMADO" || estado === "EN_CURSO";
  if (fecha === hoy) return { fecha: "Hoy", detalle: que, tono: abierto ? "hoy" : "neutro" };
  if (fecha === manana(hoy)) return { fecha: "Mañana", detalle: que, tono: "neutro" };
  const ddmm = fecha.split("-").reverse().join("/");
  if (abierto && fecha < hoy) return { fecha: ddmm, detalle: que ? `${que} · atrasado` : "Atrasado", tono: "atrasado" };
  return { fecha: ddmm, detalle: que, tono: "neutro" };
}
