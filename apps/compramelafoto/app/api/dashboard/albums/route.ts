import { NextRequest, NextResponse, after } from "next/server";
import { reportFirstAlbumIfAny } from "@/lib/meta-capi";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { Role } from "@/lib/prisma";
import { albumIdsWithAnyVideos } from "@/lib/videos/album-media-type-flags";
import {
  buildAlbumListCoverUrls,
} from "@/lib/album/album-list-cover";
import { loadAlbumListPhotoAggregates } from "@/lib/albums/album-photo-stats";
import { createAlbumForPhotographer } from "@/lib/albums/create-album-for-photographer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET: Listar álbumes del fotógrafo autenticado
export async function GET(req: NextRequest) {
  try {
    const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);

    if (error || !user) {
      return NextResponse.json(
        { error: error || "No autorizado. Se requiere rol PHOTOGRAPHER o LAB_PHOTOGRAPHER." },
        { status: 401 }
      );
    }

    let albumsWithCount: Array<Record<string, unknown>>;

    const buildWhere = (includeDeletedAt: boolean) => {
      const base: Record<string, unknown> = {
        OR: [
          { userId: user.id },
          { photos: { some: { userId: user.id } } },
        ],
      };
      if (includeDeletedAt) base.deletedAt = null;
      return base;
    };

    try {
      const albums = await prisma.album.findMany({
        where: buildWhere(true) as any,
        include: {
          coverPhoto: { select: { id: true, originalKey: true, previewUrl: true } },
          photos: {
            where: { isRemoved: false },
            take: 1,
            orderBy: { createdAt: "asc" },
            select: { id: true, previewUrl: true, originalKey: true },
          },
        },
        orderBy: { createdAt: "desc" },
      });

      const aggregates = await loadAlbumListPhotoAggregates(
        prisma,
        albums.map((a) => a.id),
        user.id
      );

      albumsWithCount = albums.map((album) => {
        const agg = aggregates.get(album.id) ?? {
          photosCount: 0,
          myPhotosCount: 0,
          hasOtherContributors: false,
        };
        const { photos, ...albumRest } = album;
        const fallbackCoverPhoto = photos[0] ?? null;
        return {
          ...albumRest,
          photosCount: agg.photosCount,
          myPhotosCount: agg.myPhotosCount,
          hasOtherContributors: agg.hasOtherContributors,
          isCollaborative: album.userId !== user.id,
          expirationExtensionDays: (album as any).expirationExtensionDays ?? 0,
          ...buildAlbumListCoverUrls({
            id: album.id,
            coverPhotoId: (album as { coverPhotoId?: number | null }).coverPhotoId ?? null,
            coverThumbnailKey: (album as any).coverThumbnailKey,
            coverPhoto: album.coverPhoto,
            fallbackCoverPhoto,
            photosCount: agg.photosCount,
          }),
          showComingSoonMessage: agg.photosCount <= 0,
          firstPhotoDate: (album as any).firstPhotoDate || null,
        };
      });
    } catch (dbErr: any) {
      const msg = String(dbErr?.message ?? dbErr);
      const useFallback =
        msg.includes("coverPhotoId") ||
        msg.includes("coverPhoto") ||
        msg.includes("deletedAt") ||
        msg.includes("does not exist") ||
        msg.includes("Unknown column") ||
        msg.includes("Unknown field") ||
        msg.includes("relation");

      if (!useFallback) throw dbErr;

      try {
        const fallbackWhere = msg.includes("deletedAt") ? { userId: user.id } : { userId: user.id, deletedAt: null };
        const albums = await prisma.album.findMany({
          where: fallbackWhere as any,
          select: {
            id: true,
            title: true,
            location: true,
            eventDate: true,
            publicSlug: true,
            createdAt: true,
            showComingSoonMessage: true,
            userId: true,
            hiddenPhotosEnabled: true,
            hiddenSelfieRetentionDays: true,
            _count: {
              select: {
                photos: { where: { isRemoved: false } },
              },
            },
          },
          orderBy: { createdAt: "desc" },
        });

        const aggregates = await loadAlbumListPhotoAggregates(
          prisma,
          albums.map((a) => a.id),
          user.id
        );

        albumsWithCount = albums.map((album: any) => {
          const agg = aggregates.get(album.id) ?? {
            photosCount: album._count?.photos ?? 0,
            myPhotosCount: 0,
            hasOtherContributors: false,
          };
          const { _count, ...albumRest } = album;
          return {
            ...albumRest,
            photosCount: agg.photosCount,
            myPhotosCount: agg.myPhotosCount,
            hasOtherContributors: agg.hasOtherContributors,
            isCollaborative: album.userId !== user.id,
            expirationExtensionDays: album.expirationExtensionDays ?? 0,
            coverPhotoUrl: null,
            showComingSoonMessage: album.showComingSoonMessage || false,
            firstPhotoDate: album.firstPhotoDate || null,
          };
        });
      } catch (fallbackErr: any) {
        const fallbackMsg = String(fallbackErr?.message ?? "");
        const useMinimalSelect =
          fallbackMsg.includes("deletedAt") ||
          fallbackMsg.includes("hiddenPhotosEnabled") ||
          fallbackMsg.includes("hiddenSelfieRetentionDays") ||
          fallbackMsg.includes("does not exist");
        if (useMinimalSelect) {
          const albums = await prisma.album.findMany({
            where: { userId: user.id },
            select: {
              id: true,
              title: true,
              location: true,
              eventDate: true,
              publicSlug: true,
              createdAt: true,
              showComingSoonMessage: true,
              userId: true,
              _count: {
                select: {
                  photos: { where: { isRemoved: false } },
                },
              },
            },
            orderBy: { createdAt: "desc" },
          });
          albumsWithCount = albums.map((album: any) => {
            const { _count, ...albumRest } = album;
            return {
            ...albumRest,
            photosCount: album._count?.photos ?? 0,
            myPhotosCount: album._count?.photos ?? 0,
            hasOtherContributors: false,
            isCollaborative: false,
            expirationExtensionDays: 0,
            coverPhotoUrl: null,
            showComingSoonMessage: album.showComingSoonMessage || false,
            firstPhotoDate: album.firstPhotoDate || null,
            hiddenPhotosEnabled: false,
            hiddenSelfieRetentionDays: null,
          };
          });
        } else {
          throw fallbackErr;
        }
      }
    }

    const albumIds = albumsWithCount.map((album) => Number(album.id)).filter((id) => id > 0);
    const albumsWithVideos = await albumIdsWithAnyVideos(prisma, albumIds);
    const albumsPayload = albumsWithCount.map((album) => {
      const photosCount = Number(album.photosCount) || 0;
      const id = Number(album.id);
      return {
        ...album,
        hasPhotos: photosCount > 0,
        hasVideos: albumsWithVideos.has(id),
      };
    });

    return NextResponse.json(albumsPayload);
  } catch (err: any) {
    console.error("GET /api/dashboard/albums ERROR >>>", err);
    return NextResponse.json(
      { error: "Error obteniendo álbumes", detail: String(err?.message ?? err) },
      { status: 500 }
    );
  }
}

// POST: Crear nuevo álbum
export async function POST(req: NextRequest) {
  try {
    const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);

    if (error || !user) {
      return NextResponse.json(
        { error: error || "No autorizado. Se requiere rol PHOTOGRAPHER o LAB_PHOTOGRAPHER." },
        { status: 401 }
      );
    }

    const body = await req.json();
    const result = await createAlbumForPhotographer(user, body);

    // Campañas de Meta: si es su primer álbum real, se avisa (después de responder).
    const createdAlbumId = result.createdAlbumId;
    if (createdAlbumId != null) {
      after(() => reportFirstAlbumIfAny({ userId: user.id, albumId: createdAlbumId, req }));
    }

    return NextResponse.json(result.body, { status: result.status });

  } catch (err: any) {
    console.error("POST /api/dashboard/albums ERROR >>>", err);
    return NextResponse.json(
      { error: "Error creando álbum", detail: String(err?.message ?? err) },
      { status: 500 }
    );
  }
}
