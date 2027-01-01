import "server-only";
import { OrderOrigin, OrderStatus, prisma } from "@/lib/prisma";
import type { AvanceDeCopias, CanjeParaEmbudo } from "@/lib/schools/embudo-pedidos-escolares";
import { canjesCompletosDeTienda } from "@/lib/schools/canje-de-tienda";

/**
 * El canje de los pedidos de la tienda escolar (servidor): qué packs hay, si ya se canjearon todos
 * y cómo va ese canje en imprenta. La regla está en `canje-de-tienda.ts`.
 */

const PRODUCCION = { printBatchName: true, sentToPrintAt: true, printedAt: true, deliveredAt: true } as const;

/** Los packs pagados de cada pre-compra de la tienda (canjeados o no). */
export async function packsDeTienda(preCompraIds: number[]) {
  const ids = [...new Set(preCompraIds)];
  if (ids.length === 0) return [];
  return prisma.order.findMany({
    where: {
      origin: OrderOrigin.PREVENTA_PACK,
      status: OrderStatus.PAID,
      preCompraPaymentRef: { in: ids.map(String) },
    },
    select: {
      id: true,
      createdAt: true,
      preCompraPaymentRef: true,
      redemptionOrderId: true,
      redemptionPaymentRefsJson: true,
    },
    orderBy: { id: "asc" },
  });
}

export type DisenoDeCanje = {
  id: number;
  status: string;
  albumOrderId: number | null;
  reviewNote: string | null;
  approvedAt: Date | null;
  printBatchName: string | null;
  sentToPrintAt: Date | null;
  printedAt: Date | null;
  deliveredAt: Date | null;
};

export type AvanceDeCanje = Omit<CanjeParaEmbudo, "disenos" | "copias"> & {
  disenos: DisenoDeCanje[];
  copias: (AvanceDeCopias & { printBatchName?: string | null }) | null;
};

/** Libritos y copias de cada pedido de canje, como los necesita el embudo para ubicarlo. */
export async function avanceDeCanjes(canjeIds: number[]): Promise<Map<number, AvanceDeCanje>> {
  const ids = [...new Set(canjeIds)];
  const salida = new Map<number, AvanceDeCanje>();
  if (ids.length === 0) return salida;
  const [disenos, conCopias, avances] = await Promise.all([
    prisma.designProject.findMany({
      where: { albumOrderId: { in: ids } },
      select: { id: true, status: true, albumOrderId: true, reviewNote: true, approvedAt: true, ...PRODUCCION },
      orderBy: { id: "asc" },
    }),
    prisma.orderItem.findMany({
      where: { orderId: { in: ids }, productType: { not: "DIGITAL" } },
      select: { orderId: true },
      distinct: ["orderId"],
    }),
    prisma.schoolCopiesPrintJob.findMany({ where: { orderId: { in: ids } }, select: { orderId: true, ...PRODUCCION } }),
  ]);
  const conCopiasSet = new Set(conCopias.map((c) => c.orderId));
  for (const id of ids) {
    const delCanje = disenos
      .filter((d) => d.albumOrderId === id)
      .map((d) => ({ ...d, status: String(d.status) }));
    const tieneCopiasFisicas = conCopiasSet.has(id);
    const avance = avances.find((a) => a.orderId === id);
    const copias =
      tieneCopiasFisicas && delCanje.length === 0
        ? {
            printBatchName: avance?.printBatchName ?? null,
            sentToPrintAt: avance?.sentToPrintAt ?? null,
            printedAt: avance?.printedAt ?? null,
            deliveredAt: avance?.deliveredAt ?? null,
          }
        : null;
    salida.set(id, { disenos: delCanje, tieneCopiasFisicas, copias });
  }
  return salida;
}

/** Pre-compra → pedido del canje, sólo si ya se canjearon todos sus packs. */
export async function canjesDeTienda(preCompraIds: number[]): Promise<Map<number, number>> {
  const salida = new Map<number, number>();
  for (const [ref, canjeId] of canjesCompletosDeTienda(await packsDeTienda(preCompraIds))) {
    const id = Number(ref);
    if (Number.isInteger(id)) salida.set(id, canjeId);
  }
  return salida;
}
