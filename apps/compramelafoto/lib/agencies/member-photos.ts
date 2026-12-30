import { prisma } from "@/lib/prisma";
import { effectiveCommissionBps } from "@/lib/agencies/rules";
import { buildSalesReport } from "@/lib/agencies/sales-report";
import { leerMarcaPiloto } from "@/lib/split-1n-piloto/snapshot";

/** Tope de miniaturas por página: la vista de fotos admite 60 pedidos por minuto y por persona. */
export const MEMBER_PHOTOS_PAGE_SIZE = 36;
const MEMBER_SALES_LIMIT = 100;

export type MemberSale = {
  orderId: number;
  createdAt: string;
  albumId: number;
  photoIds: number[];
  /** Lo que le corresponde por sus fotos en ese pedido. */
  payableCents: number;
  /** De eso, lo que Mercado Pago ya le mandó directo. */
  autoPaidCents: number;
};

export type MemberPhotos = {
  photos: Array<{ id: number; albumId: number; createdAt: string; sold: boolean }>;
  total: number;
  page: number;
  pages: number;
  sales: MemberSale[];
};

/**
 * Fotos y ventas propias de un miembro del equipo. Sólo lectura, y sólo lo suyo: nunca devuelve
 * datos del comprador, ni fotos de otros fotógrafos, ni lo que pagó el cliente por ellas.
 */
export async function loadMemberPhotos(params: { agencyId: number; userId: number; page: number }): Promise<MemberPhotos> {
  const { agencyId, userId } = params;
  const agency = await prisma.agency.findUnique({
    where: { id: agencyId },
    select: {
      ownerUserId: true,
      defaultCommissionBps: true,
      members: { where: { userId }, select: { commissionBps: true } },
      albums: { where: { album: { deletedAt: null } }, select: { albumId: true } },
    },
  });
  const albumIds = agency?.albums.map((a) => a.albumId) ?? [];
  if (!agency || albumIds.length === 0) return { photos: [], total: 0, page: 1, pages: 1, sales: [] };

  const where = { albumId: { in: albumIds }, userId, isRemoved: false };
  const [total, orders] = await Promise.all([
    prisma.photo.count({ where }),
    prisma.order.findMany({
      where: { albumId: { in: albumIds }, status: "PAID", isTest: false, items: { some: { photo: { userId } } } },
      orderBy: { createdAt: "desc" },
      take: MEMBER_SALES_LIMIT,
      select: {
        id: true, createdAt: true, albumId: true, totalCents: true, platformCommissionCents: true, pricingSnapshot: true,
        items: { select: { photoId: true, subtotalCents: true, productType: true, photo: { select: { userId: true } } } },
      },
    }),
  ]);
  const pages = Math.max(1, Math.ceil(total / MEMBER_PHOTOS_PAGE_SIZE));
  const page = Math.min(Math.max(1, params.page), pages);
  const rows = await prisma.photo.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * MEMBER_PHOTOS_PAGE_SIZE,
    take: MEMBER_PHOTOS_PAGE_SIZE,
    select: { id: true, albumId: true, createdAt: true },
  });
  const soldRows = rows.length
    ? await prisma.orderItem.findMany({
        where: { photoId: { in: rows.map((r) => r.id) }, order: { status: "PAID", isTest: false } },
        select: { photoId: true },
        distinct: ["photoId"],
      })
    : [];
  const sold = new Set(soldRows.map((s) => s.photoId));
  const me = { userId, name: "", commissionBps: effectiveCommissionBps({ commissionBps: agency.members[0]?.commissionBps ?? null }, agency) };

  const sales = orders.map((o): MemberSale => {
    // Mismas cuentas que «Ventas por fotógrafo», pedido por pedido.
    const { rows: report } = buildSalesReport({
      ownerUserId: agency.ownerUserId,
      people: [me],
      uploadsByUser: new Map(),
      orders: [{
        id: o.id, createdAt: o.createdAt, albumId: o.albumId, totalCents: o.totalCents,
        platformCommissionCents: o.platformCommissionCents,
        autoPaid: (leerMarcaPiloto(o.pricingSnapshot)?.reparto?.equipo ?? []).map((p) => ({ userId: p.userId, cents: p.pesos })),
        items: o.items.map((it) => ({
          photoId: it.photoId,
          authorUserId: it.photo.userId ?? agency.ownerUserId,
          subtotalCents: it.subtotalCents,
          productType: String(it.productType),
        })),
      }],
    });
    const mine = report.find((r) => r.userId === userId);
    return {
      orderId: o.id,
      createdAt: o.createdAt.toISOString(),
      albumId: o.albumId,
      photoIds: [...new Set(o.items.filter((it) => it.photo.userId === userId).map((it) => it.photoId))],
      payableCents: mine?.payableCents ?? 0,
      autoPaidCents: mine?.autoPaidCents ?? 0,
    };
  });

  return {
    photos: rows.map((r) => ({ id: r.id, albumId: r.albumId, createdAt: r.createdAt.toISOString(), sold: sold.has(r.id) })),
    total, page, pages, sales,
  };
}
