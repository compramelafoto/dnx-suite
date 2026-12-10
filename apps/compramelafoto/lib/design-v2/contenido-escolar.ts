import "server-only";
import { prisma } from "@/lib/prisma";
import { textoDeContenido, type ItemDeContenido } from "@/lib/entrega-qr/contenido";

/**
 * «Qué lleva el sobre» de los pedidos escolares, con el mismo texto que ve quien escanea el QR
 * (`resolverCodigo`): cantidad y tipo de impresiones, libritos y cantidad de digitales. Las copias y los
 * digitales cuelgan del pedido de canje (`Order.redemptionOrderId`); en la tienda escolar, ese pedido
 * se llega desde la preventa por `Order.preCompraPaymentRef`.
 */

/** Del id de cada preventa (tienda escolar) al pedido de canje donde están sus copias y digitales. */
export async function canjeDePreventas(preCompraIds: number[]): Promise<Map<number, number>> {
  const ids = [...new Set(preCompraIds)];
  const salida = new Map<number, number>();
  if (ids.length === 0) return salida;
  const packs = await prisma.order.findMany({
    where: { preCompraPaymentRef: { in: ids.map(String) }, redemptionOrderId: { not: null } },
    select: { preCompraPaymentRef: true, redemptionOrderId: true },
  });
  for (const p of packs) {
    const pre = Number(p.preCompraPaymentRef);
    if (Number.isInteger(pre) && p.redemptionOrderId != null) salida.set(pre, p.redemptionOrderId);
  }
  return salida;
}

/** Los ítems (impresas y digitales) de cada pedido de canje. */
export async function itemsDeCanjes(orderIds: number[]): Promise<Map<number, ItemDeContenido[]>> {
  const ids = [...new Set(orderIds)];
  const salida = new Map<number, ItemDeContenido[]>();
  if (ids.length === 0) return salida;
  const filas = await prisma.orderItem.findMany({
    where: { orderId: { in: ids } },
    select: { orderId: true, productType: true, size: true, quantity: true },
    orderBy: { id: "asc" },
  });
  for (const f of filas) {
    const lista = salida.get(f.orderId) ?? [];
    lista.push({
      tipo: String(f.productType) === "DIGITAL" ? "DIGITAL" : "IMPRESA",
      medida: f.size?.trim() || null,
      cantidad: f.quantity,
    });
    salida.set(f.orderId, lista);
  }
  return salida;
}

export type PedidoParaContenido = {
  /** Pedido de canje (copias y digitales); null si no hay (el librito de la tienda sin canje). */
  canjeId: number | null;
  /** Libritos que lleva el sobre. */
  libritos: number;
};

/** Texto de contenido de cada pedido, en el mismo orden que `pedidos`. */
export async function textosDeContenido(pedidos: PedidoParaContenido[]): Promise<string[]> {
  const items = await itemsDeCanjes(pedidos.flatMap((p) => (p.canjeId != null ? [p.canjeId] : [])));
  return pedidos.map((p) => textoDeContenido(p.canjeId != null ? (items.get(p.canjeId) ?? []) : [], p.libritos));
}
