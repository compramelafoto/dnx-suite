/**
 * Descarte de pedidos "superados" (el cliente volvió a comprar el mismo álbum).
 *
 * ÚNICO lugar del conector que lee `buyerEmail` y `buyerPhone`: los necesita
 * `isOrderSuperseded` para emparejar al comprador. Ese dato se usa sólo adentro de
 * esta función y de ella salen únicamente los pedidos que sobreviven (sin contacto).
 */
import type { PrismaClient } from "@prisma/client";
import type { OrderForSupersededCheck } from "@/lib/order-superseded";

export type SupersedeCheck = (
  order: OrderForSupersededCheck,
) => Promise<{ superseded: boolean }>;

/** La verificación real usa el cliente Prisma global; se carga recién cuando hace falta. */
export async function realSupersedeCheck(): Promise<SupersedeCheck> {
  const mod = await import("@/lib/order-superseded");
  return (order) => mod.isOrderSuperseded(order);
}

export async function excludeSuperseded<T extends { id: number }>(
  prisma: PrismaClient,
  orders: T[],
  check: SupersedeCheck,
): Promise<T[]> {
  if (orders.length === 0) return [];
  const contacts = await prisma.order.findMany({
    where: { id: { in: orders.map((o) => o.id) } },
    select: {
      id: true,
      albumId: true,
      buyerEmail: true,
      buyerUserId: true,
      buyerPhone: true,
      createdAt: true,
    },
  });
  const byId = new Map(contacts.map((c) => [c.id, c]));
  const kept: T[] = [];
  for (const o of orders) {
    const c = byId.get(o.id);
    if (!c) {
      kept.push(o);
      continue;
    }
    const res = await check(c);
    if (!res.superseded) kept.push(o);
  }
  return kept;
}
