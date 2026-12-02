import "server-only";
import { prisma } from "@/lib/prisma";
import { alumnoDesdeRefs } from "./alumno-del-pedido";
import { asignarExtrasACanjes, esTamanoDeCopia, normalizarEmail } from "./extras-de-la-familia-reglas";

/**
 * Las compras extra de copias de las familias escolares viajan con el canje de su alumno: salen en
 * su carpeta de la descarga (y en «Copias sueltas» del lote), con el nombre y el curso, y dejan de
 * ofrecerse en «Impresiones» para no imprimirlas dos veces. Ver `extras-de-la-familia-reglas`.
 */

type Compra = { id: number; albumId: number | null; buyerEmail: string | null; createdAt: Date };

/** Canjes escolares (packs del Excel con alumno) de esos álbumes, con el correo de quien canjeó. */
async function canjesEscolares(albumIds: number[]) {
  if (albumIds.length === 0) return [];
  const packs = await prisma.order.findMany({
    where: { albumId: { in: albumIds }, redemptionOrderId: { not: null } },
    select: { redemptionOrderId: true, redemptionPaymentRefsJson: true },
  });
  const ids = packs.filter((p) => alumnoDesdeRefs(p.redemptionPaymentRefsJson)).map((p) => p.redemptionOrderId!);
  if (ids.length === 0) return [];
  const canjes = await prisma.order.findMany({
    where: { id: { in: ids }, status: "PAID" },
    select: { id: true, albumId: true, buyerEmail: true, createdAt: true },
  });
  return canjes.map((c) => ({ id: c.id, albumId: c.albumId, email: c.buyerEmail, createdAt: c.createdAt }));
}

/** Compras pagadas comunes (no canjes, no de prueba) con al menos una copia, de esos correos y álbumes. */
async function comprasDeCopias(albumIds: number[], emails: string[]) {
  if (albumIds.length === 0 || emails.length === 0) return [];
  return prisma.order.findMany({
    where: {
      albumId: { in: albumIds },
      status: "PAID",
      isTest: false,
      redeemsOrderId: null,
      origin: "STANDARD_CHECKOUT",
      OR: emails.map((e) => ({ buyerEmail: { equals: e, mode: "insensitive" as const } })),
      items: { some: { productType: { in: ["PRINT", "FRAME"] } } },
    },
    select: { id: true, albumId: true, buyerEmail: true, createdAt: true },
  });
}

function asignar(canjes: Awaited<ReturnType<typeof canjesEscolares>>, compras: Compra[]) {
  const salida = new Map<number, number>();
  const albums = new Set(compras.map((c) => c.albumId));
  for (const albumId of albums) {
    const delAlbum = asignarExtrasACanjes(
      canjes.filter((c) => c.albumId === albumId),
      compras.filter((c) => c.albumId === albumId).map((c) => ({ id: c.id, email: c.buyerEmail, createdAt: c.createdAt })),
    );
    for (const [k, v] of delAlbum) salida.set(k, v);
  }
  return salida;
}

/**
 * Los ítems de copia (con medida, sin libritos) que la familia compró aparte y que van con este
 * canje. Vacío si el canje no es escolar o la familia no compró nada más.
 */
export async function copiasExtraDelCanje(canje: { id: number; albumId: number | null; buyerEmail: string | null }) {
  if (canje.albumId == null || !normalizarEmail(canje.buyerEmail)) return [];
  const canjes = await canjesEscolares([canje.albumId]);
  if (!canjes.some((c) => c.id === canje.id)) return [];
  const emails = [...new Set(canjes.filter((c) => normalizarEmail(c.email) === normalizarEmail(canje.buyerEmail)).map((c) => c.email!))];
  const compras = await comprasDeCopias([canje.albumId], emails);
  const asignadas = asignar(canjes, compras);
  const mias = compras.filter((c) => asignadas.get(c.id) === canje.id).map((c) => c.id);
  if (mias.length === 0) return [];
  const items = await prisma.orderItem.findMany({
    where: { orderId: { in: mias }, productType: { in: ["PRINT", "FRAME"] } },
    include: { photo: { select: { originalKey: true } } },
    orderBy: { id: "asc" },
  });
  return items.filter((it) => esTamanoDeCopia(it.size));
}

/**
 * De estos pedidos, cuáles son compras extra de una familia escolar hechas sólo de copias: esos
 * salen con el canje del alumno, no por «Impresiones».
 */
export async function pedidosQueVanConElCanje(
  pedidos: Array<Compra & { origin: string | null; redeemsOrderId: number | null; items: Array<{ size: string | null }> }>,
): Promise<Set<number>> {
  const candidatas = pedidos.filter(
    (p) => p.origin === "STANDARD_CHECKOUT" && p.redeemsOrderId == null && p.items.length > 0 && p.items.every((it) => esTamanoDeCopia(it.size)),
  );
  const albumIds = [...new Set(candidatas.map((p) => p.albumId).filter((x): x is number => x != null))];
  const canjes = await canjesEscolares(albumIds);
  if (canjes.length === 0) return new Set();
  return new Set(asignar(canjes, candidatas).keys());
}
