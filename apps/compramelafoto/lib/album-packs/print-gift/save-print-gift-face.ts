import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { generateR2Key, uploadToR2 } from "@/lib/r2-client";
import { indexFaces } from "@/lib/faces/rekognition";
import { compressSelfie, GrowingPackFaceError } from "@/lib/album-packs/growing-pack/save-growing-pack-face";
import { isPrintGiftEnabled } from "./print-gift-config";
import { buildPrintGiftSelectionKey, PRINT_GIFT_PACK_MARKER } from "./print-gift-rules";

const SELFIE_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Guarda (con permiso) la selfie que se pide en la pantalla de compra para el regalo
 * «todas las fotos donde aparece». La indexa en Rekognition para encontrar a la persona en las
 * fotos que ya están y en las que se suban después, y devuelve la llave con la que el pedido
 * la toma al crearse. Mismo guardado que el pack «Todas mis fotos» que se va sumando.
 */
export async function savePrintGiftFace(params: {
  albumId: number;
  file: File;
}): Promise<{ key: string }> {
  const album = await prisma.album.findUnique({
    where: { id: params.albumId },
    select: { id: true, deletedAt: true },
  });
  if (!album || album.deletedAt) throw new GrowingPackFaceError("Álbum no encontrado.", 404);
  if (!(await isPrintGiftEnabled(album.id))) {
    throw new GrowingPackFaceError("Este álbum no tiene fotos de regalo.", 400);
  }

  if (!params.file.type.startsWith("image/")) {
    throw new GrowingPackFaceError("El archivo debe ser una imagen.", 400);
  }
  let buffer: Buffer = Buffer.from(await params.file.arrayBuffer());
  if (buffer.length > SELFIE_UPLOAD_MAX_BYTES) {
    throw new GrowingPackFaceError("La selfie no puede superar 5 MB.", 400);
  }
  try {
    buffer = await compressSelfie(buffer);
  } catch (err) {
    console.warn("[print-gift] no se pudo comprimir la selfie, uso la original", err);
  }

  const key = buildPrintGiftSelectionKey(crypto.randomUUID());

  // Primero la cara: si Rekognition no encuentra ninguna, no guardamos nada.
  const faces = await indexFaces({
    imageBytes: new Uint8Array(buffer),
    externalImageId: `printgift_${album.id}_${key.slice(-12)}`,
  });
  const faceId = faces[0]?.rekognitionFaceId ?? null;
  if (!faceId) {
    throw new GrowingPackFaceError(
      "No encontramos una cara en la selfie. Probá con otra foto.",
      400
    );
  }

  const selfieKey = generateR2Key("selfie.jpg", "selfies");
  await uploadToR2(buffer, selfieKey, "image/jpeg");

  await prisma.growingPackFace.create({
    data: {
      albumId: album.id,
      albumPackId: PRINT_GIFT_PACK_MARKER,
      selectionSessionId: key,
      faceId,
      selfieKey,
      consentAt: new Date(),
    },
    select: { id: true },
  });
  return { key };
}
