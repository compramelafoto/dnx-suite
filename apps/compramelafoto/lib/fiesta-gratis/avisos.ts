import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import { getAlbumsReadiness } from "@/lib/analysis/album-analysis-readiness";
import { searchFacesByFaceId } from "@/lib/faces/rekognition";
import { FACE_SEARCH_PERSON_PHOTOS } from "@/lib/faces/face-search-limits";
import { generateBiometricDeletionToken } from "@/lib/face-matching/biometric-deletion-token";
import { generateFacePhotosToken } from "@/lib/face-matching/face-photos-token";
import { correoFotosGratis } from "./correo";

/** Invitados por vuelta (la tarea corre cada 5 minutos). */
const POR_VUELTA = 80;

/**
 * Avisa a cada invitado que ya están sus fotos gratis.
 *
 * Busca la cara de la selfie entre TODAS las caras del álbum. El aviso común compara sólo la
 * cara más grande de cada foto, y en una fiesta casi todas las fotos son grupales.
 *
 * `lastNotifiedAt` guarda cuándo se lo buscó por última vez (haya o no fotos suyas): se lo
 * vuelve a buscar sólo si después se subieron fotos. Quien se registra tarde tiene la marca
 * vacía y entra en la vuelta siguiente.
 */
export async function avisarFiestasGratis(albumIds: number[]) {
  const resumen = { revisados: 0, avisados: 0, errores: 0 };
  if (albumIds.length === 0) return resumen;

  const listos = [...(await getAlbumsReadiness(albumIds)).values()].filter((r) => r.ready && r.lastPhotoAt);
  const appUrl = process.env.APP_URL || "https://www.compramelafoto.com";

  for (const { albumId, lastPhotoAt } of listos) {
    const invitados = await prisma.albumInterest.findMany({
      where: {
        albumId,
        faceId: { not: null },
        biometricConsent: true,
        biometricDeletedAt: null,
        expiresAt: { gt: new Date() },
        OR: [{ lastNotifiedAt: null }, { lastNotifiedAt: { lt: lastPhotoAt! } }],
      },
      select: {
        id: true,
        email: true,
        name: true,
        firstName: true,
        faceId: true,
        lastNotifiedAt: true,
        album: { select: { title: true } },
      },
      orderBy: { id: "asc" },
      take: POR_VUELTA - resumen.revisados,
    });

    for (const invitado of invitados) {
      // Se reserva antes de buscar, para que dos vueltas a la vez no manden dos correos.
      const ahora = new Date();
      const reserva = await prisma.albumInterest.updateMany({
        where: { id: invitado.id, lastNotifiedAt: invitado.lastNotifiedAt },
        data: { lastNotifiedAt: ahora },
      });
      if (reserva.count === 0) continue;
      resumen.revisados++;

      try {
        const caras = await searchFacesByFaceId(invitado.faceId!, { ...FACE_SEARCH_PERSON_PHOTOS, maxFaces: 4096 });
        const parecido = new Map(caras.map((c) => [c.rekognitionFaceId, c.similarity ?? 0]));
        const detecciones = await prisma.faceDetection.findMany({
          where: { rekognitionFaceId: { in: [...parecido.keys()] }, photo: { albumId, isRemoved: false } },
          select: { id: true, photoId: true, rekognitionFaceId: true },
        });
        const yaAvisadas = await prisma.faceMatchEvent.findMany({
          where: { albumInterestId: invitado.id, notifiedAt: { not: null } },
          select: { photoId: true },
        });
        const vistas = new Set(yaAvisadas.map((e) => e.photoId));
        const nuevas = detecciones.filter((d) => !vistas.has(d.photoId) && vistas.add(d.photoId));
        if (nuevas.length === 0) continue;

        const correo = correoFotosGratis({
          nombre: invitado.firstName || invitado.name,
          titulo: invitado.album.title,
          cantidad: vistas.size,
          enlace: `${appUrl}/mis-fotos/${generateFacePhotosToken(invitado.id, albumId)}`,
          enlaceBorrar: `${appUrl}/delete-biometric?token=${generateBiometricDeletionToken(invitado.id, invitado.email)}`,
        });
        // Estas filas son también el permiso para ver y descargar cada foto.
        await prisma.faceMatchEvent.createMany({
          data: nuevas.map((d) => ({
            albumInterestId: invitado.id,
            photoId: d.photoId,
            faceDetectionId: d.id,
            similarity: parecido.get(d.rekognitionFaceId) ?? 0,
            notifiedAt: ahora,
          })),
        });

        const envio = await sendEmail({ to: invitado.email, ...correo });
        if (!envio.success) throw new Error(envio.error || "El correo no salió");

        resumen.avisados++;
      } catch (err) {
        resumen.errores++;
        console.error("[fiesta-gratis] falló un invitado, se reintenta:", { interestId: invitado.id, error: String(err) });
        await prisma.faceMatchEvent.deleteMany({ where: { albumInterestId: invitado.id, notifiedAt: ahora } });
        await prisma.albumInterest.update({
          where: { id: invitado.id },
          data: { lastNotifiedAt: invitado.lastNotifiedAt },
        });
      }
    }
    if (resumen.revisados >= POR_VUELTA) break;
  }
  return resumen;
}
