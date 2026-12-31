import { prisma } from "@/lib/prisma";
import { queueOrderConfirmationEmail } from "@/lib/order-confirmation-email";
import { claveComprobanteGrupo, separarPedidosDeGrupo } from "@/lib/split-1n-carrito-evento/cron";

/**
 * Red de seguridad del comprobante al comprador ("Tu pedido #N fue confirmado").
 *
 * El comprobante se encola al aprobarse el pago (`runAlbumOrderPaidSideEffects`). Si eso falla,
 * el comprador se queda sin aviso y nadie se entera: pasó con el pedido 3791 (03/10/2026).
 * Esta tarea busca pedidos pagados recientes sin su comprobante en la cola y lo vuelve a encolar.
 *
 * Misma regla que el envío original: todo pedido pagado lleva comprobante, salvo la preventa
 * sin fotos (esa recibe el correo de acceso al pack). Los pedidos de prueba no se tocan.
 *
 * La ventana es corta a propósito: sólo pedidos creados en los últimos 3 días, para no mandarle
 * de golpe un comprobante viejo a alguien que compró hace semanas. Se espera 15 minutos desde la
 * creación para no pisarse con un pago que todavía se está procesando.
 */

export const VENTANA_DIAS = 3;
export const ESPERA_MINUTOS = 15;
const TOPE_PEDIDOS = 500;

export type ReencolarConfirmacionesResult = {
  dryRun: boolean;
  revisados: number;
  faltantes: number[];
  /** Carritos de evento pagados sin su comprobante único (uno por grupo, no por pedido). */
  gruposFaltantes: string[];
  reencolados: number;
  fallidos: number;
};

export function claveConfirmacion(orderId: number): string {
  return `order_confirmed_album_${orderId}`;
}

export async function runReencolarConfirmacionesPedido(options?: {
  dryRun?: boolean;
  now?: Date;
}): Promise<ReencolarConfirmacionesResult> {
  const dryRun = options?.dryRun ?? false;
  const now = options?.now ?? new Date();
  const desde = new Date(now.getTime() - VENTANA_DIAS * 24 * 60 * 60 * 1000);
  const hasta = new Date(now.getTime() - ESPERA_MINUTOS * 60 * 1000);

  const pedidos = await prisma.order.findMany({
    where: {
      status: "PAID",
      isTest: false,
      createdAt: { gte: desde, lte: hasta },
      OR: [{ origin: { not: "PREVENTA_PACK" } }, { items: { some: {} } }],
    },
    select: { id: true, pricingSnapshot: true },
    orderBy: { id: "asc" },
    take: TOPE_PEDIDOS,
  });

  const result: ReencolarConfirmacionesResult = {
    dryRun,
    revisados: pedidos.length,
    faltantes: [],
    gruposFaltantes: [],
    reencolados: 0,
    fallidos: 0,
  };
  if (pedidos.length === 0) return result;

  // Los pedidos de un carrito de evento llevan un solo comprobante por grupo.
  const { sueltos, grupos } = separarPedidosDeGrupo(pedidos);
  const encolados = await prisma.emailQueue.findMany({
    where: {
      idempotencyKey: {
        in: [...sueltos.map((id) => claveConfirmacion(id)), ...grupos.map((g) => claveComprobanteGrupo(g))],
      },
    },
    select: { idempotencyKey: true },
  });
  const yaEncoladas = new Set(encolados.map((e) => e.idempotencyKey));
  const sinComprobante = sueltos.filter((id) => !yaEncoladas.has(claveConfirmacion(id)));
  // Los canjes que eligió el fotógrafo por la familia no llevan comprobante a propósito, salvo
  // que traigan digitales (el comprobante lleva el link de descarga).
  const elegidosPorFotografo = sinComprobante.length
    ? await prisma.schoolPhotoChosenByPhotographer.findMany({
        where: { redemptionOrderId: { in: sinComprobante } },
        select: { redemptionOrderId: true },
      })
    : [];
  const conDigitales = elegidosPorFotografo.length
    ? await prisma.orderItem.findMany({
        where: { orderId: { in: elegidosPorFotografo.map((e) => e.redemptionOrderId) }, productType: "DIGITAL" },
        select: { orderId: true },
        distinct: ["orderId"],
      })
    : [];
  const llevanLink = new Set(conDigitales.map((c) => c.orderId));
  const sinAviso = new Set(
    elegidosPorFotografo.map((e) => e.redemptionOrderId).filter((id) => !llevanLink.has(id)),
  );
  result.faltantes = sinComprobante.filter((id) => !sinAviso.has(id));
  result.gruposFaltantes = grupos.filter((g) => !yaEncoladas.has(claveComprobanteGrupo(g)));

  if (dryRun) return result;
  if (result.gruposFaltantes.length > 0) {
    const { encolarComprobanteGrupo } = await import("@/lib/split-1n-carrito-evento/correo");
    for (const grupoId of result.gruposFaltantes) {
      try {
        if (await encolarComprobanteGrupo(grupoId)) result.reencolados++;
      } catch (err) {
        result.fallidos++;
        console.error("[reencolar-confirmaciones-pedido] fallo_grupo", { grupoId, err });
      }
    }
  }
  if (result.faltantes.length === 0) return result;

  for (const orderId of result.faltantes) {
    try {
      await queueOrderConfirmationEmail(orderId);
      result.reencolados++;
    } catch (err) {
      result.fallidos++;
      console.error("[reencolar-confirmaciones-pedido] fallo", { orderId, err });
    }
  }

  // Que quede a la vista: si esto se repite, el envío original se está rompiendo.
  await prisma.adminSystemMessage.create({
    data: {
      type: "ORDER_CONFIRMATION_REQUEUED",
      title: "Comprobantes de pedido reenviados por el control horario",
      body:
        `Pedidos pagados que no tenían el comprobante al comprador: ${result.faltantes.join(", ")}.\n` +
        `Reencolados: ${result.reencolados}. Fallidos: ${result.fallidos}.`,
    },
  });

  return result;
}
