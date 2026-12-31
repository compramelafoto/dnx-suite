import { prisma } from "@/lib/prisma";
import { resolveHiddenAlbumVisitorAccess } from "@/lib/hidden-album-audit";
import { photoIdsWithFaceInAlbum } from "./photo-ids-with-face";

export type PublicAlbumPhotoRow = {
  id: number;
  previewUrl: string;
  originalKey: string;
};

export async function filterPublicAlbumPhotosForHiddenVisitor(
  albumId: number,
  hiddenPhotosEnabled: boolean,
  allPhotos: PublicAlbumPhotoRow[],
  options: {
    photographerBypassGrant: boolean;
    simulateClientView: boolean;
    grantCookieValue: string | null;
  }
): Promise<{
  initialHasGrant: boolean;
  photos: PublicAlbumPhotoRow[];
  /** De las fotos que ve por su selfie, donde aparece su rostro. `null` si no corresponde. */
  recognizedPhotoIds: number[] | null;
}> {
  const photographerBypass = options.photographerBypassGrant && !options.simulateClientView;
  if (!hiddenPhotosEnabled) {
    return { initialHasGrant: photographerBypass, photos: allPhotos, recognizedPhotoIds: null };
  }
  if (photographerBypass) {
    return { initialHasGrant: true, photos: allPhotos, recognizedPhotoIds: null };
  }

  const grant = await resolveHiddenAlbumVisitorAccess(albumId, options.grantCookieValue, prisma);
  if (grant.hasGrant) {
    const allowed = new Set(grant.allowedPhotoIds ?? []);
    const photos = allPhotos.filter((p) => allowed.has(p.id));
    // El permiso junta «donde lo reconocimos» y «sin ningún rostro»: las que tienen rostro son suyas.
    const recognizedPhotoIds = await photoIdsWithFaceInAlbum(
      albumId,
      photos.map((p) => p.id)
    ).catch((err: unknown) => {
      console.error("[hidden-album] no se pudieron separar las fotos con rostro", {
        albumId,
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    });
    return { initialHasGrant: true, photos, recognizedPhotoIds };
  }

  return { initialHasGrant: false, photos: [], recognizedPhotoIds: null };
}
