import { Prisma, type PrismaClient } from "@prisma/client";

/**
 * Un pedido de álbum con impresiones genera además un `PrintOrder` copia (etiqueta
 * `ALBUM_ORDER:{orderId}`, ver `create-album-order-print-order-mirror.ts`). Es la misma venta: todo
 * informe que sume `Order` + `PrintOrder` tiene que descartar esas copias o la cuenta dos veces.
 */

/** Condición SQL: el `PrintOrder` con alias `po` NO es copia de un pedido de álbum. */
export const poIsNotAlbumCopySql = Prisma.sql`NOT EXISTS (
  SELECT 1 FROM unnest(po."tags") AS tag WHERE starts_with(tag, 'ALBUM_ORDER:')
)`;

/**
 * Filtro de Prisma equivalente. Prisma no filtra una lista por cómo empiezan sus elementos, así que
 * se buscan antes los ids. Se piden los sueltos y no las copias porque son pocos y casi no crecen.
 */
export async function standalonePrintOrderWhere(
  prisma: Pick<PrismaClient, "$queryRaw">
): Promise<{ AND: [{ id: { in: number[] } }] }> {
  const rows = await prisma.$queryRaw<Array<{ id: number }>>(
    Prisma.sql`SELECT po."id" FROM "PrintOrder" po WHERE ${poIsNotAlbumCopySql}`
  );
  // En `AND` para poder combinarlo con un `where` que ya filtre por `id`.
  return { AND: [{ id: { in: rows.map((r) => r.id) } }] };
}
