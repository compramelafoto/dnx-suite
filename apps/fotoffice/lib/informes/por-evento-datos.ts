import "server-only";
import { prisma } from "@repo/db";
import { decimalArsToMinor } from "@/lib/membership/money";
import { esEstadoPedido } from "@/lib/pedidos/constantes";
import { resumenDePlan } from "@/lib/pedidos/estado";
import { nombreDeContacto } from "@/lib/pedidos/nombre-contacto";
import { fechaDeBase, fechaParaBase, pesosDeBase, planesDe } from "@/lib/pedidos/plan";
import { esFechaDeEntrega } from "@/lib/pedidos/resumen";
import { puedeVerInformes, type CtxInformes } from "./acceso";
import { sumarDias } from "./fechas";
import { sumarMeses } from "./periodos";
import { DIAS_PENDIENTES_RECIENTES, dineroDelEvento, tienePendiente, type CuentaEvento, type DineroDelEvento, type VistaPorEvento } from "./por-evento";

/** Tope de eventos que se leen de una vez (la vista «Con algo pendiente» no tiene rango de fechas). */
export const MAX_EVENTOS = 2000;
const LOTE = 500;

export type FilaEvento = {
  id: string;
  numero: string;
  evento: string;
  /** "aaaa-mm-dd". */
  fecha: string;
  cliente: string;
  dinero: DineroDelEvento;
};

export type PorEvento = {
  filas: FilaEvento[];
  demasiados: boolean;
  /** En «pendientes» sin `todo`: eventos de hace más de un año que también tienen algo pendiente. */
  anteriores: number;
};

/**
 * Los eventos (pedidos con fecha de evento, sin cancelar y que no son entregas del mostrador) con
 * lo que entra y lo que sale de cada uno. `mes` ("aaaa-mm") filtra por la fecha del evento; la vista
 * «pendientes» trae los del último año que tengan algo por cobrar o por pagar (con `todo`, de
 * cualquier fecha). Sin permiso para
 * ver dinero devuelve vacío sin leer nada.
 */
export async function cargarPorEvento(ctx: CtxInformes, opciones: { vista: VistaPorEvento; mes: string; hoy: string; todo?: boolean }): Promise<PorEvento> {
  if (!puedeVerInformes(ctx)) return { filas: [], demasiados: false, anteriores: 0 };
  const { workspaceId } = ctx;
  const desde = `${opciones.mes}-01`;
  const hasta = sumarDias(`${sumarMeses(opciones.mes, 1)}-01`, -1);
  const pedidos = await prisma.fotofficePedido.findMany({
    where: {
      workspaceId,
      status: { in: ["CONFIRMADO", "EN_CURSO", "COMPLETADO"] },
      eventDate: opciones.vista === "mes" ? { gte: fechaParaBase(desde), lte: fechaParaBase(hasta) } : { not: null },
    },
    select: {
      id: true,
      number: true,
      status: true,
      totalArs: true,
      eventDate: true,
      eventLabel: true,
      presupuestoId: true,
      client: { select: { firstName: true, lastName: true, businessName: true } },
    },
    orderBy: [{ eventDate: "asc" }, { number: "asc" }],
    take: MAX_EVENTOS + 1,
  });
  const demasiados = pedidos.length > MAX_EVENTOS;
  const eventos = pedidos.slice(0, MAX_EVENTOS).filter((p) => p.eventDate !== null && !esFechaDeEntrega(p));

  const limite = sumarDias(opciones.hoy, -DIAS_PENDIENTES_RECIENTES);
  let anteriores = 0;
  const filas: FilaEvento[] = [];
  for (let i = 0; i < eventos.length; i += LOTE) {
    const lote = eventos.slice(i, i + LOTE);
    const ids = lote.map((p) => p.id);
    const [planes, cuentas] = await Promise.all([planesDe(workspaceId, ids), cuentasDeEventos(workspaceId, ids)]);
    for (const p of lote) {
      if (!esEstadoPedido(p.status)) continue;
      const plan = planes.get(p.id) ?? { cuotas: [], imputaciones: [] };
      const r = resumenDePlan(plan.cuotas, plan.imputaciones, { hoy: opciones.hoy, estadoPedido: p.status, total: pesosDeBase(p.totalArs) });
      const dinero = dineroDelEvento(
        { vendido: r.total, cobrado: r.cobrado, cancelado: false, cuotas: r.cuotas, cuentas: cuentas.get(p.id) ?? [] },
        opciones.hoy,
      );
      if (opciones.vista === "pendientes" && !tienePendiente(dinero)) continue;
      if (opciones.vista === "pendientes" && !opciones.todo && fechaDeBase(p.eventDate!) < limite) {
        anteriores++;
        continue;
      }
      filas.push({
        id: p.id,
        numero: p.number,
        evento: p.eventLabel?.trim() || "Evento",
        fecha: fechaDeBase(p.eventDate!),
        cliente: nombreDeContacto(p.client),
        dinero,
      });
    }
  }
  return { filas, demasiados, anteriores };
}

/** Las cuentas a pagar de varios pedidos, agrupadas por pedido. */
export async function cuentasDeEventos(workspaceId: string, pedidoIds: readonly string[]): Promise<Map<string, CuentaEvento[]>> {
  const mapa = new Map<string, CuentaEvento[]>();
  if (pedidoIds.length === 0) return mapa;
  const filas = await prisma.fotofficeCuentaPagar.findMany({
    where: { workspaceId, pedidoId: { in: [...pedidoIds] } },
    select: {
      id: true,
      pedidoId: true,
      concept: true,
      amountArs: true,
      dueDate: true,
      paidAt: true,
      supplier: { select: { firstName: true, lastName: true, businessName: true } },
    },
  });
  for (const c of filas) {
    if (!c.pedidoId) continue;
    const lista = mapa.get(c.pedidoId) ?? [];
    lista.push({
      id: c.id,
      concepto: c.concept,
      proveedor: c.supplier ? nombreDeContacto(c.supplier) : null,
      importe: decimalArsToMinor(c.amountArs) / 100,
      vence: c.dueDate ? fechaDeBase(c.dueDate) : null,
      pagada: c.paidAt !== null,
    });
    mapa.set(c.pedidoId, lista);
  }
  return mapa;
}
