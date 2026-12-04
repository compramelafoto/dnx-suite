import "server-only";
import { prisma } from "@repo/db";
import { decimalArsToMinor } from "@/lib/membership/money";
import { esEstadoPedido } from "@/lib/pedidos/constantes";
import { resumenDePlan } from "@/lib/pedidos/estado";
import { nombreDeContacto } from "@/lib/pedidos/nombre-contacto";
import { fechaDeBase, fechaParaBase, pesosDeBase, planesDe } from "@/lib/pedidos/plan";
import { puedeVerInformes, type CtxInformes } from "./acceso";
import type { CobroPendiente, PagoPendiente } from "./cronograma";

/** Tope de filas por lectura (pedidos con cuotas, cuentas a pagar). */
export const MAX_FILAS_CRONOGRAMA = 5000;
const LOTE = 500;

function nombreDeCuota(position: number, cantidad: number): string {
  if (cantidad === 1) return "Pago único";
  if (position === 1) return `Seña (1 de ${cantidad})`;
  return `Cuota ${position} de ${cantidad}`;
}

/**
 * Las cuotas con saldo (de pedidos sin cancelar) que vencen hasta `hasta`, las atrasadas
 * incluidas, con el cliente y el evento.
 */
export async function leerCobrosPendientes(workspaceId: string, hoy: string, hasta: string): Promise<{ cobros: CobroPendiente[]; demasiados: boolean }> {
  const pedidos = await prisma.fotofficePedido.findMany({
    where: {
      workspaceId,
      status: { in: ["CONFIRMADO", "EN_CURSO", "COMPLETADO"] },
      cuotas: { some: { workspaceId, dueDate: { lte: fechaParaBase(hasta) } } },
    },
    select: {
      id: true,
      number: true,
      status: true,
      totalArs: true,
      eventLabel: true,
      client: { select: { firstName: true, lastName: true, businessName: true } },
    },
    take: MAX_FILAS_CRONOGRAMA + 1,
  });
  const demasiados = pedidos.length > MAX_FILAS_CRONOGRAMA;
  const cobros: CobroPendiente[] = [];
  const lista = pedidos.slice(0, MAX_FILAS_CRONOGRAMA);
  for (let i = 0; i < lista.length; i += LOTE) {
    const lote = lista.slice(i, i + LOTE);
    const planes = await planesDe(workspaceId, lote.map((p) => p.id));
    for (const p of lote) {
      if (!esEstadoPedido(p.status)) continue;
      const plan = planes.get(p.id) ?? { cuotas: [], imputaciones: [] };
      const r = resumenDePlan(plan.cuotas, plan.imputaciones, { hoy, estadoPedido: p.status, total: pesosDeBase(p.totalArs) });
      for (const c of r.cuotas) {
        if (c.saldo <= 0 || c.dueDate > hasta) continue;
        cobros.push({
          clave: c.id,
          pedidoId: p.id,
          numero: p.number,
          cliente: nombreDeContacto(p.client),
          evento: p.eventLabel?.trim() || null,
          cuota: nombreDeCuota(c.position, r.cuotas.length),
          fecha: c.dueDate,
          importe: c.saldo,
        });
      }
    }
  }
  return { cobros, demasiados };
}

/** Las cuentas a pagar sin pago vigente que vencen hasta `hasta` o no tienen fecha. */
export async function leerPagosPendientes(workspaceId: string, hasta: string): Promise<{ pagos: PagoPendiente[]; demasiados: boolean }> {
  const filas = await prisma.fotofficeCuentaPagar.findMany({
    where: { workspaceId, paidAt: null, OR: [{ dueDate: null }, { dueDate: { lte: fechaParaBase(hasta) } }] },
    select: {
      id: true,
      concept: true,
      amountArs: true,
      dueDate: true,
      pedidoId: true,
      pedido: { select: { number: true, eventLabel: true, status: true, client: { select: { firstName: true, lastName: true, businessName: true } } } },
      supplier: { select: { firstName: true, lastName: true, businessName: true } },
    },
    take: MAX_FILAS_CRONOGRAMA + 1,
  });
  const demasiados = filas.length > MAX_FILAS_CRONOGRAMA;
  const pagos = filas
    .slice(0, MAX_FILAS_CRONOGRAMA)
    // Un pedido cancelado no tiene que pagar lo que no se hizo (sigue en «A pagar» para decidirlo).
    .filter((c) => c.pedido?.status !== "CANCELADO")
    .map(
      (c): PagoPendiente => ({
        clave: c.id,
        pedidoId: c.pedidoId,
        numero: c.pedido?.number ?? null,
        concepto: c.concept,
        proveedor: c.supplier ? nombreDeContacto(c.supplier) : null,
        evento: c.pedido ? [c.pedido.eventLabel?.trim(), nombreDeContacto(c.pedido.client)].filter(Boolean).join(" · ") : null,
        fecha: c.dueDate ? fechaDeBase(c.dueDate) : null,
        importe: decimalArsToMinor(c.amountArs) / 100,
      }),
    );
  return { pagos, demasiados };
}

/** Todo lo pendiente para el cronograma. Sin permiso para ver dinero devuelve vacío sin leer. */
export async function cargarCronograma(ctx: CtxInformes, hoy: string, hasta: string) {
  if (!puedeVerInformes(ctx)) return { cobros: [], pagos: [], demasiados: false };
  const [c, p] = await Promise.all([leerCobrosPendientes(ctx.workspaceId, hoy, hasta), leerPagosPendientes(ctx.workspaceId, hasta)]);
  return { cobros: c.cobros, pagos: p.pagos, demasiados: c.demasiados || p.demasiados };
}
