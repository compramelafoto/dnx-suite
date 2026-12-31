/**
 * Todo el acceso a Prisma del conector. Reglas:
 * - `select` explícito siempre.
 * - Nunca se selecciona `buyerEmail` ni `buyerPhone` (la única excepción, para el
 *   descarte de pedidos superados, vive aparte en `superseded.ts`).
 * - Siempre acotado a `albumIds` (los álbumes del fotógrafo).
 * - `Order.totalCents` son pesos enteros.
 */
import type { PrismaClient } from "@prisma/client";

export const PAGE_SIZE = 10;

export type AlbumRow = {
  id: number;
  title: string;
  publicSlug: string;
  expiresAt: Date;
  digitalPhotoPriceCents: number | null;
};

export type AlbumOrderStats = { started: number; paid: number; paidTotal: number };

export type AlbumEstado = "activos" | "por_vencer" | "vencidos";

const MS_DIA = 86_400_000;

export async function paidSales(
  prisma: PrismaClient,
  albumIds: number[],
  since: Date,
): Promise<{ count: number; total: number }> {
  const r = await prisma.order.aggregate({
    where: { albumId: { in: albumIds }, status: "PAID", isTest: false, createdAt: { gte: since } },
    _sum: { totalCents: true },
    _count: { _all: true },
  });
  return { count: r._count?._all ?? 0, total: r._sum?.totalCents ?? 0 };
}

/** Conteos de pedidos por álbum (pedidos iniciados = todos los estados salvo prueba). */
export async function orderStatsByAlbum(
  prisma: PrismaClient,
  albumIds: number[],
  since?: Date,
): Promise<Map<number, AlbumOrderStats>> {
  const rows = await prisma.order.groupBy({
    by: ["albumId", "status"],
    where: {
      albumId: { in: albumIds },
      isTest: false,
      ...(since ? { createdAt: { gte: since } } : {}),
    },
    _count: { _all: true },
    _sum: { totalCents: true },
  });
  const out = new Map<number, AlbumOrderStats>();
  for (const r of rows) {
    const s = out.get(r.albumId) ?? { started: 0, paid: 0, paidTotal: 0 };
    const n = r._count?._all ?? 0;
    s.started += n;
    if (r.status === "PAID") {
      s.paid += n;
      s.paidTotal += r._sum?.totalCents ?? 0;
    }
    out.set(r.albumId, s);
  }
  return out;
}

/** Pedidos sin pagar (PENDING o FAILED) por álbum desde `since`, antes del descarte de superados. */
export async function unpaidCountsByAlbum(
  prisma: PrismaClient,
  albumIds: number[],
  since: Date,
): Promise<Map<number, number>> {
  const rows = await prisma.order.groupBy({
    by: ["albumId"],
    where: {
      albumId: { in: albumIds },
      isTest: false,
      status: { in: ["PENDING", "FAILED"] },
      createdAt: { gte: since },
    },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.albumId, r._count?._all ?? 0]));
}

export async function interestedNoBuyByAlbum(
  prisma: PrismaClient,
  albumIds: number[],
): Promise<Map<number, number>> {
  const rows = await prisma.albumInterest.groupBy({
    by: ["albumId"],
    where: { albumId: { in: albumIds }, hasPurchased: false },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.albumId, r._count?._all ?? 0]));
}

export async function albumsBasic(
  prisma: PrismaClient,
  albumIds: number[],
): Promise<Array<{ id: number; title: string; expiresAt: Date }>> {
  return prisma.album.findMany({
    where: { id: { in: albumIds }, deletedAt: null },
    select: { id: true, title: true, expiresAt: true },
  });
}

/** Página de álbumes (orden id descendente). Pide uno de más para saber si hay otra página. */
export async function albumsPage(
  prisma: PrismaClient,
  albumIds: number[],
  estado: AlbumEstado,
  now: Date,
  cursorId: number | null,
): Promise<AlbumRow[]> {
  const en7 = new Date(now.getTime() + 7 * MS_DIA);
  const expires =
    estado === "vencidos"
      ? { lte: now }
      : estado === "por_vencer"
        ? { gt: now, lte: en7 }
        : { gt: now };
  return prisma.album.findMany({
    where: {
      deletedAt: null,
      id: cursorId !== null ? { in: albumIds, lt: cursorId } : { in: albumIds },
      expiresAt: expires,
    },
    select: {
      id: true,
      title: true,
      publicSlug: true,
      expiresAt: true,
      digitalPhotoPriceCents: true,
    },
    orderBy: { id: "desc" },
    take: PAGE_SIZE + 1,
  });
}

export async function albumDetailRow(
  prisma: PrismaClient,
  albumId: number,
): Promise<AlbumRow | null> {
  return prisma.album.findFirst({
    where: { id: albumId, deletedAt: null },
    select: {
      id: true,
      title: true,
      publicSlug: true,
      expiresAt: true,
      digitalPhotoPriceCents: true,
    },
  });
}

export async function albumExtras(
  prisma: PrismaClient,
  albumId: number,
): Promise<{
  visiblePacks: number;
  interestedNoBuy: number;
  subscribers: number;
  notified3w: number;
  notified2w: number;
  notified1w: number;
}> {
  const [visiblePacks, interestedNoBuy, subscribers, notified3w, notified2w, notified1w] =
    await Promise.all([
      prisma.albumPack.count({ where: { albumId, isActive: true } }),
      prisma.albumInterest.count({ where: { albumId, hasPurchased: false } }),
      prisma.albumNotification.count({ where: { albumId } }),
      prisma.albumNotification.count({ where: { albumId, notifiedAt3Weeks: true } }),
      prisma.albumNotification.count({ where: { albumId, notifiedAt2Weeks: true } }),
      prisma.albumNotification.count({ where: { albumId, notifiedAt1Week: true } }),
    ]);
  return { visiblePacks, interestedNoBuy, subscribers, notified3w, notified2w, notified1w };
}

export type UnpaidOrderRow = {
  id: number;
  albumId: number;
  buyerName: string | null;
  status: "PENDING" | "FAILED";
  totalCents: number;
  createdAt: Date;
  abandonedReminders: Array<{ id: string }>;
};

/** Un lote de pedidos sin pagar, del más nuevo al más viejo (id descendente). */
export async function unpaidOrdersBatch(
  prisma: PrismaClient,
  albumIds: number[],
  since: Date,
  beforeId: number | null,
  take: number,
): Promise<UnpaidOrderRow[]> {
  const rows = await prisma.order.findMany({
    where: {
      albumId: { in: albumIds },
      isTest: false,
      status: { in: ["PENDING", "FAILED"] },
      createdAt: { gte: since },
      ...(beforeId !== null ? { id: { lt: beforeId } } : {}),
    },
    select: {
      id: true,
      albumId: true,
      buyerName: true,
      status: true,
      totalCents: true,
      createdAt: true,
      abandonedReminders: { where: { channel: "EMAIL" }, select: { id: true } },
    },
    orderBy: { id: "desc" },
    take,
  });
  return rows as UnpaidOrderRow[];
}

export type RecentSaleRow = {
  id: number;
  buyerName: string | null;
  status: "PAID";
  totalCents: number;
  createdAt: Date;
  album: { title: string };
};

export async function recentSalesPage(
  prisma: PrismaClient,
  albumIds: number[],
  since: Date,
  beforeId: number | null,
): Promise<RecentSaleRow[]> {
  const rows = await prisma.order.findMany({
    where: {
      albumId: { in: albumIds },
      isTest: false,
      status: "PAID",
      createdAt: { gte: since },
      ...(beforeId !== null ? { id: { lt: beforeId } } : {}),
    },
    select: {
      id: true,
      buyerName: true,
      status: true,
      totalCents: true,
      createdAt: true,
      album: { select: { title: true } },
    },
    orderBy: { id: "desc" },
    take: PAGE_SIZE + 1,
  });
  return rows as RecentSaleRow[];
}
