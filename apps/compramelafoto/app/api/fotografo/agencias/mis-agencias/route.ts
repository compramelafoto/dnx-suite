import { NextResponse } from "next/server";
import { prisma, Role } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { bpsToPercentLabel, effectiveCommissionBps, memberNeedsTerms, resolveAgencyTerms } from "@/lib/agencies/rules";
import { parseArgentinaDateRange } from "@/lib/agencies/sales-report";
import { loadAgencySalesReport } from "@/lib/agencies/sales-report-query";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Lo que el fotógrafo del equipo ve de cada agencia. Nunca incluye datos de clientes. */
export async function GET(req?: Request) {
  const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
  if (error || !user) return NextResponse.json({ error: error || "No autorizado" }, { status: 401 });

  const me = await prisma.user.findUnique({ where: { id: user.id }, select: { mpAccessToken: true } });
  const memberships = await prisma.agencyMember.findMany({
    where: { userId: user.id, status: { in: ["ACTIVE", "REQUESTED"] } },
    orderBy: { createdAt: "desc" },
    select: {
      agencyId: true, status: true, commissionBps: true, termsVersionAccepted: true,
      agency: {
        select: {
          ownerUserId: true, name: true, logoUrl: true, defaultCommissionBps: true, termsText: true, termsVersion: true,
          albums: { where: { album: { deletedAt: null } }, select: { albumId: true, album: { select: { title: true, publicSlug: true } } } },
        },
      },
    },
  });

  // Los álbumes (y las fotos propias) sólo se muestran a miembros activos.
  const visibleAlbums = (m: (typeof memberships)[number]) => (m.status === "ACTIVE" ? m.agency.albums : []);
  const albumIds = memberships.flatMap((m) => visibleAlbums(m).map((al) => al.albumId));
  const counts = albumIds.length
    ? await prisma.photo.groupBy({
        by: ["albumId"],
        where: { albumId: { in: albumIds }, userId: user.id, isRemoved: false },
        _count: { _all: true },
      })
    : [];
  const countByAlbum = new Map(counts.map((c) => [c.albumId, c._count._all]));

  // Sus ventas del período: sólo su fila del reporte, nunca datos de clientes ni de otros fotógrafos.
  const url = new URL(req?.url ?? "http://localhost");
  const range = parseArgentinaDateRange(url.searchParams.get("desde"), url.searchParams.get("hasta"));
  const mySales = new Map<number, { photosSold: number; orders: number; payableCents: number; autoPaidCents: number; pendingCents: number }>();
  for (const m of memberships) {
    if (m.status !== "ACTIVE") continue;
    try {
      const { report } = await loadAgencySalesReport(
        { id: m.agencyId, ownerUserId: m.agency.ownerUserId, defaultCommissionBps: m.agency.defaultCommissionBps },
        range
      );
      const row = report.rows.find((r) => r.userId === user.id);
      mySales.set(m.agencyId, {
        photosSold: row?.photosSold ?? 0,
        orders: row?.orders ?? 0,
        payableCents: row?.payableCents ?? 0,
        autoPaidCents: row?.autoPaidCents ?? 0,
        pendingCents: row?.pendingCents ?? 0,
      });
    } catch (err) {
      console.warn("[mis-agencias] no se pudo armar el reporte", m.agencyId, err);
    }
  }

  return NextResponse.json({
    desde: range.desde,
    hasta: range.hasta,
    mpConnected: Boolean(me?.mpAccessToken),
    agencies: memberships.map((m) => ({
      agencyId: m.agencyId,
      name: m.agency.name,
      logoUrl: m.agency.logoUrl,
      status: m.status,
      commissionLabel: bpsToPercentLabel(effectiveCommissionBps(m, m.agency)),
      needsTerms: memberNeedsTerms(m, m.agency),
      terms: resolveAgencyTerms(m.agency),
      albums: visibleAlbums(m).map((al) => ({ albumId: al.albumId, title: al.album.title, publicSlug: al.album.publicSlug })),
      myPhotosCount: visibleAlbums(m).reduce((sum, al) => sum + (countByAlbum.get(al.albumId) ?? 0), 0),
      mySales: mySales.get(m.agencyId) ?? null,
    })),
  });
}
