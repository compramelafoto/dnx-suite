import "server-only";
import { prisma } from "@/lib/prisma";
import { alumnosDePacks } from "./alumno-de-packs";
import { asignarExtrasACanjes, esTamanoDeCopia, normalizarEmail } from "./extras-de-la-familia-reglas";

/**
 * Las compras extra de copias de las familias escolares son pedidos propios en «Pedidos escolares»:
 * una fila con el nombre y el curso del alumno, que avanza sola por los lotes (su avance vive en
 * `SchoolCopiesPrintJob`, como los canjes de sólo copias). Dejan de ofrecerse en «Impresiones» para
 * no imprimirlas dos veces. Ver `extras-de-la-familia-reglas`.
 *
 * Antes viajaban pegadas al canje del alumno, pero si el canje ya se había mandado a imprimir (o se
 * imprimió por fuera del sistema) la copia pagada quedaba sin aparecer en ningún lado
 * (San Patricio, 03/12/2026).
 */

type Compra = { id: number; albumId: number | null; buyerEmail: string | null; createdAt: Date };

/** Canjes escolares (packs con alumno, del Excel o de la tienda) de esos álbumes, con el correo de quien canjeó. */
async function canjesEscolares(albumIds: number[]) {
  if (albumIds.length === 0) return [];
  const packs = await prisma.order.findMany({
    where: { albumId: { in: albumIds }, redemptionOrderId: { not: null } },
    select: { redemptionOrderId: true, redemptionPaymentRefsJson: true, preCompraPaymentRef: true },
  });
  const alumnos = await alumnosDePacks(packs);
  const ids = packs.filter((_, i) => alumnos[i]).map((p) => p.redemptionOrderId!);
  if (ids.length === 0) return [];
  const canjes = await prisma.order.findMany({
    where: { id: { in: ids }, status: "PAID" },
    select: { id: true, albumId: true, buyerEmail: true, createdAt: true },
  });
  return canjes.map((c) => ({ id: c.id, albumId: c.albumId, email: c.buyerEmail, createdAt: c.createdAt }));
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

export type CompraAparte = {
  /** El pedido de la compra extra: su avance de imprenta se guarda con este id. */
  orderId: number;
  /** El canje del alumno al que corresponde. */
  canjeId: number;
  albumId: number;
  createdAt: Date;
  buyerEmail: string | null;
  buyerName: string | null;
  buyerPhone: string | null;
  /** En pesos, como todo `Order.totalCents`. */
  totalCents: number;
  alumno: string;
  curso: string | null;
  escuela: string | null;
};

/**
 * Las compras extra de copias de familias escolares, con el alumno y el curso de su canje. Filtra por
 * fotógrafo y álbum (el listado) o por ids de pedido (armar un lote, marcar un paso). Quedan afuera las
 * que ya están en un lote de «Impresiones» (ésas siguen por ahí) y las que traen libritos.
 */
export async function comprasAparteEscolares(filtro: {
  photographerId?: number;
  albumId?: number;
  orderIds?: number[];
}): Promise<CompraAparte[]> {
  if (filtro.orderIds && filtro.orderIds.length === 0) return [];
  const pedidos = await prisma.order.findMany({
    where: {
      status: "PAID",
      isTest: false,
      redeemsOrderId: null,
      origin: "STANDARD_CHECKOUT",
      items: { some: { productType: { in: ["PRINT", "FRAME"] } } },
      printBatchEntries: { none: { quitadoAt: null } },
      ...(filtro.orderIds ? { id: { in: filtro.orderIds } } : {}),
      ...(filtro.albumId != null ? { albumId: filtro.albumId } : {}),
      ...(filtro.photographerId != null ? { album: { userId: filtro.photographerId } } : {}),
    },
    select: {
      id: true,
      albumId: true,
      buyerEmail: true,
      buyerName: true,
      buyerPhone: true,
      totalCents: true,
      createdAt: true,
      origin: true,
      redeemsOrderId: true,
      album: { select: { school: { select: { name: true } } } },
      items: { where: { productType: { in: ["PRINT", "FRAME"] } }, select: { size: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 2000,
  });
  const candidatas = pedidos.filter(
    (p) => p.albumId != null && normalizarEmail(p.buyerEmail) && p.items.length > 0 && p.items.every((it) => esTamanoDeCopia(it.size)),
  );
  if (candidatas.length === 0) return [];
  const albumIds = [...new Set(candidatas.map((p) => p.albumId!))];
  const canjes = await canjesEscolares(albumIds);
  if (canjes.length === 0) return [];
  const asignadas = asignar(
    canjes,
    candidatas.map((p) => ({ id: p.id, albumId: p.albumId, buyerEmail: p.buyerEmail, createdAt: p.createdAt })),
  );
  const canjeIds = [...new Set(asignadas.values())];
  const packs = canjeIds.length
    ? await prisma.order.findMany({
        where: { redemptionOrderId: { in: canjeIds } },
        select: { redemptionOrderId: true, redemptionPaymentRefsJson: true, preCompraPaymentRef: true },
      })
    : [];
  const alumnos = await alumnosDePacks(packs);
  const alumnoDe = new Map(packs.map((p, i) => [p.redemptionOrderId!, alumnos[i]]));
  const refsDe = new Map(packs.map((p) => [p.redemptionOrderId!, p.redemptionPaymentRefsJson]));

  const salida: CompraAparte[] = [];
  for (const p of candidatas) {
    const canjeId = asignadas.get(p.id);
    if (canjeId == null) continue;
    const refs = refsDe.get(canjeId);
    const alumno = alumnoDe.get(canjeId);
    if (!alumno) continue;
    const escuelaRefs = refs && typeof refs === "object" ? (refs as Record<string, unknown>).schoolName : null;
    salida.push({
      orderId: p.id,
      canjeId,
      albumId: p.albumId!,
      createdAt: p.createdAt,
      buyerEmail: p.buyerEmail,
      buyerName: p.buyerName,
      buyerPhone: p.buyerPhone,
      totalCents: Number(p.totalCents ?? 0),
      alumno: alumno.alumno,
      curso: alumno.curso,
      escuela: p.album?.school?.name?.trim() || (typeof escuelaRefs === "string" && escuelaRefs.trim()) || null,
    });
  }
  return salida;
}
