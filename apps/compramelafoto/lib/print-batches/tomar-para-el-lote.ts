import type { Prisma } from "@/lib/prisma";

/** Lo que se usa de la base: así se puede probar sin Prisma. */
type Tx = Pick<Prisma.TransactionClient, "designProject" | "schoolCopiesPrintJob">;

/** Algún trabajo del lote se mandó en otro envío mientras se armaba éste. */
export class YaEnOtroLoteError extends Error {}

/**
 * Pone en el lote los libritos (`disenos`) y los pedidos de sólo copias (`ordenes`), y devuelve el
 * trabajo de cada pedido de copias (`orderId` → id). Cada uno se toma sólo si sigue sin mandar: con
 * dos envíos a la vez, la base hace esperar al segundo, que al seguir ya no los encuentra libres.
 *
 * Si falta aunque sea uno tira `YaEnOtroLoteError`. Va adentro de la transacción del envío, así ese
 * error deshace todo: ni lote, ni correo, ni trabajos a medio tomar.
 */
export async function tomarParaElLote(
  tx: Tx,
  piezas: { disenos: number[]; ordenes: number[] },
  lote: { photographerId: number; nombre: string; ahora: Date },
): Promise<Map<number, number>> {
  const disenos = [...new Set(piezas.disenos)];
  const ordenes = [...new Set(piezas.ordenes)];
  const data = { printBatchName: lote.nombre, sentToPrintAt: lote.ahora, printedAt: null, deliveredAt: null };

  if (disenos.length) {
    const { count } = await tx.designProject.updateMany({
      where: { id: { in: disenos }, photographerUserId: lote.photographerId, sentToPrintAt: null },
      data,
    });
    if (count !== disenos.length) throw new YaEnOtroLoteError();
  }
  if (ordenes.length === 0) return new Map();

  // La fila de cada pedido de copias se crea la primera vez que se manda; después se toma como el resto.
  await tx.schoolCopiesPrintJob.createMany({
    data: ordenes.map((orderId) => ({ orderId, photographerUserId: lote.photographerId })),
    skipDuplicates: true,
  });
  const { count } = await tx.schoolCopiesPrintJob.updateMany({ where: { orderId: { in: ordenes }, sentToPrintAt: null }, data });
  if (count !== ordenes.length) throw new YaEnOtroLoteError();
  const trabajos = await tx.schoolCopiesPrintJob.findMany({
    where: { orderId: { in: ordenes } },
    select: { id: true, orderId: true },
  });
  const idDe = new Map(trabajos.map((t) => [t.orderId, t.id]));
  return new Map(ordenes.map((orderId) => [orderId, idDe.get(orderId)!]));
}
