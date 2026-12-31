import { prisma } from "@/lib/prisma";
import { effectiveCommissionBps } from "@/lib/agencies/rules";
import { leerMarcaPiloto } from "@/lib/split-1n-piloto/snapshot";
import { buildSalesReport, type ReportOrder, type ReportPerson, type SalesReport } from "@/lib/agencies/sales-report";

type AgencyLike = { id: number; ownerUserId: number; defaultCommissionBps: number };

export type AgencySaleLine = {
  orderId: number;
  createdAt: string;
  albumId: number;
  albumTitle: string;
  buyerName: string | null;
  totalCents: number;
  photos: Array<{ photoId: number; authorName: string; productType: string }>;
};

/** Carga los pedidos pagados de los álbumes de la agencia en el período y arma el reporte por fotógrafo. */
export async function loadAgencySalesReport(
  agency: AgencyLike,
  range: { from: Date; to: Date },
  opts: { withSales?: boolean; salesLimit?: number } = {}
): Promise<{ report: SalesReport; sales: AgencySaleLine[]; albums: Array<{ albumId: number; title: string }> }> {
  const albumRows = await prisma.agencyAlbum.findMany({
    where: { agencyId: agency.id },
    select: { albumId: true, album: { select: { title: true } } },
  });
  const albumIds = albumRows.map((a) => a.albumId);
  const albumTitle = new Map(albumRows.map((a) => [a.albumId, a.album.title]));

  const [members, owner] = await Promise.all([
    prisma.agencyMember.findMany({
      where: { agencyId: agency.id, status: { in: ["ACTIVE", "REMOVED"] } },
      select: { userId: true, status: true, commissionBps: true, user: { select: { name: true, email: true } } },
    }),
    prisma.user.findUnique({ where: { id: agency.ownerUserId }, select: { name: true, email: true } }),
  ]);
  const people: ReportPerson[] = [
    { userId: agency.ownerUserId, name: owner?.name ?? owner?.email ?? "Dueño", commissionBps: 0 },
    ...members.map((m) => ({
      userId: m.userId,
      name: `${m.user.name ?? m.user.email}${m.status === "REMOVED" ? " (dado de baja)" : ""}`,
      commissionBps: effectiveCommissionBps(m, agency),
    })),
  ];
  const nameOf = new Map(people.map((p) => [p.userId, p.name]));

  if (albumIds.length === 0) {
    return { report: buildSalesReport({ ownerUserId: agency.ownerUserId, people, orders: [], uploadsByUser: new Map() }), sales: [], albums: [] };
  }

  const [orders, uploads] = await Promise.all([
    prisma.order.findMany({
      where: { albumId: { in: albumIds }, status: "PAID", isTest: false, createdAt: { gte: range.from, lt: range.to } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true, createdAt: true, albumId: true, totalCents: true, platformCommissionCents: true, buyerName: true, pricingSnapshot: true,
        items: { select: { photoId: true, subtotalCents: true, productType: true, photo: { select: { userId: true } } } },
      },
    }),
    prisma.photo.groupBy({
      by: ["userId"],
      where: { albumId: { in: albumIds }, isRemoved: false, createdAt: { gte: range.from, lt: range.to } },
      _count: { _all: true },
    }),
  ]);

  const reportOrders: ReportOrder[] = orders.map((o) => ({
    id: o.id,
    createdAt: o.createdAt,
    albumId: o.albumId,
    totalCents: o.totalCents,
    platformCommissionCents: o.platformCommissionCents,
    autoPaid: (leerMarcaPiloto(o.pricingSnapshot)?.reparto?.equipo ?? []).map((p) => ({ userId: p.userId, cents: p.pesos })),
    items: o.items.map((it) => ({
      photoId: it.photoId,
      authorUserId: it.photo.userId ?? agency.ownerUserId,
      subtotalCents: it.subtotalCents,
      productType: String(it.productType),
    })),
  }));
  const uploadsByUser = new Map<number, number>();
  for (const u of uploads) {
    const id = u.userId ?? agency.ownerUserId;
    uploadsByUser.set(id, (uploadsByUser.get(id) ?? 0) + u._count._all);
  }

  const report = buildSalesReport({ ownerUserId: agency.ownerUserId, people, orders: reportOrders, uploadsByUser });

  const sales: AgencySaleLine[] = opts.withSales
    ? orders.slice(0, opts.salesLimit ?? 200).map((o) => ({
        orderId: o.id,
        createdAt: o.createdAt.toISOString(),
        albumId: o.albumId,
        albumTitle: albumTitle.get(o.albumId) ?? "",
        buyerName: o.buyerName,
        totalCents: o.totalCents,
        photos: o.items.map((it) => ({
          photoId: it.photoId,
          authorName: nameOf.get(it.photo.userId ?? agency.ownerUserId) ?? `Fotógrafo #${it.photo.userId}`,
          productType: String(it.productType),
        })),
      }))
    : [];

  return { report, sales, albums: albumRows.map((a) => ({ albumId: a.albumId, title: a.album.title })) };
}
