import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  albumUsesHighQualityVariants,
  getPublicPhotoVariantConfigForAlbum,
} from "@/lib/images/photo-variant-config";
import { tryServePregeneratedVariant } from "@/lib/images/resolve-photo-variant";
import { loadVariantGenerationSourceBuffer } from "@/lib/images/photo-variant-source";
import { renderPublicWatermarkedJpeg } from "@/lib/images/watermark-render";
import { loadCenterWatermarkTextForPhoto } from "@/lib/images/watermark-photographer-center";
import { codigoDeLaRuta } from "@/lib/print-batches/entrega-del-pedido";
import { veFotos } from "@/lib/entrega-qr/reglas";
import { contextoDelSobre } from "@/lib/entrega-qr/vista";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ codigo: string; photoId: string }> };

const NO_ENCONTRADA = () => NextResponse.json({ error: "Foto no encontrada" }, { status: 404 });

/**
 * GET ?tam=chica|grande — una foto del pedido del QR, SIEMPRE con marca de agua. Sin sesión (o sin
 * derecho a ver fotos) responde 404, igual que si no existiera: la etiqueta va pegada afuera del
 * sobre y cualquiera la puede escanear. Sólo fotos que van en ese pedido.
 */
export async function GET(req: NextRequest, context: Ctx) {
  const { codigo: crudo, photoId: idCrudo } = await context.params;
  const photoId = Number(idCrudo);
  const codigo = codigoDeLaRuta(crudo);
  if (!codigo || !Number.isInteger(photoId)) return NextResponse.json({ error: "Foto no encontrada" }, { status: 404 });
  const c = await contextoDelSobre(codigo);
  if (typeof c === "string" || !veFotos(c.actor) || !c.p.fotos.some((f) => f.photoId === photoId)) {
    return NO_ENCONTRADA();
  }
  const photo = await prisma.photo.findUnique({
    where: { id: photoId },
    select: { id: true, albumId: true, previewUrl: true, originalKey: true, thumbWatermarkedKey: true, previewWatermarkedKey: true, album: { select: { createdAt: true } } },
  });
  if (!photo || photo.albumId !== c.p.albumId) return NO_ENCONTRADA();

  const mode = req.nextUrl.searchParams.get("tam") === "grande" ? "preview" : "thumb";
  const albumCreatedAt = photo.album?.createdAt ?? null;
  const guardada = await tryServePregeneratedVariant({
    photo,
    mode,
    requireHighQuality: albumUsesHighQualityVariants(albumCreatedAt, photo.albumId),
    albumId: photo.albumId,
  });
  if (guardada) {
    guardada.headers.set("Cache-Control", "private, max-age=86400");
    return guardada;
  }
  try {
    const { buffer } = await loadVariantGenerationSourceBuffer({
      photoId: photo.id,
      albumId: photo.albumId,
      previewUrl: photo.previewUrl,
      originalKey: photo.originalKey,
    });
    const centerText = await loadCenterWatermarkTextForPhoto(prisma, { photoId: photo.id, albumId: photo.albumId });
    const jpg = await renderPublicWatermarkedJpeg(buffer, mode, getPublicPhotoVariantConfigForAlbum(albumCreatedAt, photo.albumId), centerText ? { centerText } : undefined);
    return new Response(new Uint8Array(jpg), {
      headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=86400" },
    });
  } catch {
    return NextResponse.json({ error: "Foto no disponible" }, { status: 404 });
  }
}
