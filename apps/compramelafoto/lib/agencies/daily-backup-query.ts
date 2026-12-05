import { prisma } from "@/lib/prisma";
import { ordenarFotosDelBackup, resumirBackup, type FotoSubida } from "@/lib/agencies/daily-backup";

type AgencyLike = { id: number; ownerUserId: number };

/**
 * Originales que subió el equipo en el día, en los álbumes de la agencia.
 * Los álbumes de la agencia son siempre del dueño, así que el dueño puede bajar sus originales.
 */
export async function loadDailyBackup(agency: AgencyLike, range: { from: Date; to: Date }, onlyAlbumId?: number) {
  const albumRows = await prisma.agencyAlbum.findMany({
    where: { agencyId: agency.id, ...(onlyAlbumId ? { albumId: onlyAlbumId } : {}), album: { userId: agency.ownerUserId, deletedAt: null } },
    select: { albumId: true, album: { select: { title: true } } },
    orderBy: { albumId: "desc" },
  });
  const albums = albumRows.map((a) => ({ albumId: a.albumId, title: a.album.title }));
  if (albums.length === 0) return { albums, fotos: [] as FotoSubida[], nameOf: (id: number) => `Fotógrafo #${id}` };

  const rows = await prisma.photo.findMany({
    where: {
      albumId: { in: albums.map((a) => a.albumId) },
      isRemoved: false,
      storageDeletedAt: null,
      createdAt: { gte: range.from, lt: range.to },
    },
    select: { id: true, albumId: true, userId: true, originalFilename: true },
    orderBy: { id: "asc" },
  });
  const fotos: FotoSubida[] = rows.map((r) => ({
    id: r.id,
    albumId: r.albumId,
    authorUserId: r.userId ?? agency.ownerUserId,
    originalFilename: r.originalFilename,
  }));

  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(fotos.map((f) => f.authorUserId))] } },
    select: { id: true, name: true, email: true },
  });
  const names = new Map(users.map((u) => [u.id, u.name?.trim() || u.email]));
  const nameOf = (id: number) => names.get(id) ?? `Fotógrafo #${id}`;
  return { albums, fotos, nameOf };
}

export async function loadDailyBackupSummary(agency: AgencyLike, range: { from: Date; to: Date }) {
  const { albums, fotos, nameOf } = await loadDailyBackup(agency, range);
  return resumirBackup(fotos, albums, nameOf);
}

export async function loadDailyBackupAlbum(agency: AgencyLike, range: { from: Date; to: Date }, albumId: number) {
  const { albums, fotos, nameOf } = await loadDailyBackup(agency, range, albumId);
  const album = albums[0];
  if (!album) return null;
  return { album, fotos: ordenarFotosDelBackup(fotos, nameOf), nameOf };
}
