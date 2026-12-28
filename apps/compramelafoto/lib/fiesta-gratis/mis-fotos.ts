import { prisma } from "@/lib/prisma";
import { verifyFacePhotosToken } from "@/lib/face-matching/face-photos-token";
import { digitalDeliveryOriginalR2KeyCandidates } from "@/lib/digital-delivery-r2-key";
import { fileExistsInR2 } from "@/lib/r2-client";
import { tieneFotosGratis } from "./regla";

export type FotoDelInvitado = { id: number; originalKey: string; previewUrl: string };

/**
 * Fotos que puede ver y descargar quien abre el enlace de su correo: sólo las que le avisamos,
 * y sólo si el álbum las regala. `null` si el enlace no vale.
 */
export async function fotosDelInvitado(token: string): Promise<{ titulo: string; fotos: FotoDelInvitado[] } | null> {
  const datos = verifyFacePhotosToken(token);
  if (!datos) return null;

  const [invitado, ajustes] = await Promise.all([
    prisma.albumInterest.findFirst({
      where: { id: datos.interestId, albumId: datos.albumId },
      select: { album: { select: { title: true, deletedAt: true } } },
    }),
    prisma.albumSalesSettings.findUnique({
      where: { albumId: datos.albumId },
      select: { allowedCapabilities: true },
    }),
  ]);
  if (!invitado || invitado.album.deletedAt || !tieneFotosGratis(ajustes)) return null;

  const fotos = await prisma.photo.findMany({
    where: {
      albumId: datos.albumId,
      isRemoved: false,
      storageDeletedAt: null,
      faceMatchEvents: { some: { albumInterestId: datos.interestId, notifiedAt: { not: null } } },
    },
    select: { id: true, originalKey: true, previewUrl: true },
    orderBy: [{ capturedAt: "asc" }, { id: "asc" }],
  });
  return { titulo: invitado.album.title, fotos };
}

/** Archivo en alta de la foto, o `null` si ya no está guardado. */
export async function archivoEnAlta(foto: FotoDelInvitado): Promise<string | null> {
  for (const key of digitalDeliveryOriginalR2KeyCandidates(foto)) {
    if (await fileExistsInR2(key)) return key;
  }
  return null;
}
