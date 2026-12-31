import { porcentajeDe } from "./calculo";

/**
 * Comisión por venta de evento (spec 2026-12-21-bandeja-ventas-eventos-design.md §6). Módulo PURO, en
 * centavos enteros.
 *
 * Quien vendió el evento (el pedido tiene `vendedorUserId`) gana el % configurado del TOTAL del pedido.
 * La gana con el primer cobro sin anular (la seña), con la fecha de ese cobro.
 *
 * El origen lleva el pedido, la persona y el importe: `venta-evento:<pedidoId>:<userId>:<comisionMinor>`.
 * Si cambia cualquiera de los tres, el origen anotado deja de valer, se corrige y se anota el nuevo.
 */

export const PREFIJO_VENTA_EVENTO = "venta-evento:";

export function origenVentaEvento(pedidoId: string, userId: number, comisionMinor: number): string {
  return `${PREFIJO_VENTA_EVENTO}${pedidoId}:${userId}:${comisionMinor}`;
}

export function leerOrigenVentaEvento(ref: string): { pedidoId: string; userId: number; comisionMinor: number } | null {
  if (!ref.startsWith(PREFIJO_VENTA_EVENTO)) return null;
  const partes = ref.slice(PREFIJO_VENTA_EVENTO.length).split(":");
  if (partes.length !== 3) return null;
  const [pedidoId, usuario, importe] = partes as [string, string, string];
  if (!pedidoId || !/^\d+$/.test(usuario) || !/^\d+$/.test(importe)) return null;
  const userId = Number(usuario);
  const comisionMinor = Number(importe);
  if (!Number.isSafeInteger(userId) || userId <= 0 || !Number.isSafeInteger(comisionMinor)) return null;
  return { pedidoId, userId, comisionMinor };
}

/**
 * La comisión del pedido y cuándo se ganó; null si no corresponde (cancelado, sin cobros, sin total, sin
 * porcentaje o un importe que redondea a cero). `cobros` son los cobros SIN ANULAR.
 */
export function comisionDelPedido(
  p: { totalMinor: number; cobros: readonly { montoMinor: number; fecha: Date }[]; cancelado: boolean },
  pct: number,
): { comisionMinor: number; fecha: Date } | null {
  if (p.cancelado || p.totalMinor <= 0 || !(pct > 0)) return null;
  const cobros = p.cobros.filter((c) => c.montoMinor > 0);
  if (cobros.length === 0) return null;
  const comisionMinor = porcentajeDe(p.totalMinor, pct);
  if (comisionMinor <= 0) return null;
  const fecha = cobros.reduce((min, c) => (c.fecha.getTime() < min.getTime() ? c.fecha : min), cobros[0]!.fecha);
  return { comisionMinor, fecha };
}
