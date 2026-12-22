import type { PhotoStorageCleanupStatus } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { deleteFace, deleteFacesInBatches } from "@/lib/faces/rekognition";
import {
  faceRowsSafeToForget,
  type FaceDeletionOutcome,
} from "@/lib/album-cleanup/face-rows-safe-to-forget";
import {
  createFacePacer,
  isRekognitionThrottle,
  PAUSE_BETWEEN_CALLS_MS,
} from "@/lib/album-cleanup/face-pacer";
import { deletePhotoR2AssetsOrThrow } from "@/lib/photo-r2-cleanup";
import { deleteFromR2 } from "@/lib/r2-client";
import { isPrismaFkViolation } from "@/lib/album-cleanup/destructive-delete";

/** Espera cuando no quedan caras pendientes y la purga de fotos sigue corriendo. */
const IDLE_WAIT_MS = 1000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export type PhotoPurgeSource = {
  id: number;
  albumId: number;
  originalKey: string;
  previewUrl: string;
  thumbWatermarkedKey?: string | null;
  previewWatermarkedKey?: string | null;
  storageCleanupStatus?: PhotoStorageCleanupStatus;
  storageDeletedAt?: Date | null;
};

export type PhotoPurgeResult = {
  externalOps: number;
};

export type FaceCleanupResult = {
  retired: number;
  calls: number;
  throttled: number;
  /** Tamaño de pedido con el que terminó: muestra cuánto acepta Amazon. */
  lastBatchSize: number;
  /** Caras que Amazon no borró sin decir que no existen. */
  unconfirmed: number;
  /** Error que cortó el paso (Amazon caído, credencial vencida). Las caras quedan pendientes. */
  error: string | null;
};

/**
 * Borra de Amazon las caras de fotos ya purgadas y olvida de la base **sólo** las que ya no
 * están allá: el `rekognitionFaceId` es lo único con lo que se puede volver a intentar.
 *
 * Corre a la par de la purga de fotos, que va dejando caras pendientes: termina en
 * `deadlineMs`, o antes si no queda ninguna y `moreComing` dice que no vendrán más.
 */
export async function retirePendingFaces(
  deadlineMs: number,
  moreComing: () => boolean
): Promise<FaceCleanupResult> {
  const pacer = createFacePacer();
  const unconfirmed: number[] = [];
  let retired = 0;
  let calls = 0;
  let throttled = 0;
  let error: string | null = null;

  while (Date.now() < deadlineMs) {
    const expectMore = moreComing();
    const rows = await prisma.faceDetection.findMany({
      where: {
        photo: { storageCleanupStatus: { not: "ACTIVE" } },
        ...(unconfirmed.length > 0 ? { id: { notIn: unconfirmed } } : {}),
      },
      orderBy: { id: "asc" },
      take: pacer.batchSize,
      select: { id: true, rekognitionFaceId: true },
    });
    if (rows.length === 0) {
      if (!expectMore) break;
      await sleep(IDLE_WAIT_MS);
      continue;
    }

    // Las filas sin `rekognitionFaceId` no tienen nada que borrar en Amazon.
    const faceIds = rows.map((r) => r.rekognitionFaceId).filter((id) => id !== "");
    let gone = new Set<string>();
    if (faceIds.length > 0) {
      calls += 1;
      try {
        gone = new Set(await deleteFacesInBatches(faceIds));
        pacer.onSuccess();
      } catch (err: unknown) {
        if (isRekognitionThrottle(err)) {
          throttled += 1;
          await sleep(pacer.onThrottle());
          continue;
        }
        error = err instanceof Error ? err.message : String(err);
        break;
      }
    }

    const outcomes: FaceDeletionOutcome[] = rows.map((r) => ({
      id: r.id,
      faceId: r.rekognitionFaceId,
      deleted: r.rekognitionFaceId === "" || gone.has(r.rekognitionFaceId),
    }));
    const forgettable = faceRowsSafeToForget(outcomes);
    if (forgettable.length > 0) {
      await prisma.faceDetection.deleteMany({ where: { id: { in: forgettable } } });
    }
    retired += forgettable.length;
    unconfirmed.push(...outcomes.filter((o) => !o.deleted).map((o) => o.id));
    await sleep(PAUSE_BETWEEN_CALLS_MS);
  }

  return {
    retired,
    calls,
    throttled,
    lastBatchSize: pacer.batchSize,
    unconfirmed: unconfirmed.length,
    error,
  };
}

function tombstoneKey(photoId: number, kind: "original" | "preview"): string {
  return `purged/photo-${photoId}/${kind}`;
}

/**
 * Borra los archivos y la metadata de una foto. Las caras van aparte
 * (`retirePendingFaces`). Si un archivo no se pudo borrar, falla y la foto queda ACTIVE:
 * la próxima corrida la vuelve a intentar.
 */
export async function purgePhotoStorageAndMetadata(
  photo: PhotoPurgeSource,
  opts: { hasOrderItem: boolean }
): Promise<PhotoPurgeResult> {
  let externalOps = 0;

  const hasR2Keys =
    photo.originalKey &&
    !photo.originalKey.startsWith("purged/") &&
    photo.previewUrl &&
    !photo.previewUrl.includes("purged/photo-");

  if (hasR2Keys) {
    externalOps += 1;
    await deletePhotoR2AssetsOrThrow({
      id: photo.id,
      originalKey: photo.originalKey,
      previewUrl: photo.previewUrl,
      thumbWatermarkedKey: photo.thumbWatermarkedKey,
      previewWatermarkedKey: photo.previewWatermarkedKey,
    });
  }

  const now = new Date();
  const finalStatus: PhotoStorageCleanupStatus = opts.hasOrderItem
    ? "PURGED_WITH_REFERENCES"
    : "STORAGE_PURGED";

  await prisma.$transaction([
    // `faceDetection` NO se borra acá: lo hace `retirePendingFaces`, y sólo las que Amazon
    // confirmó. Borrarlas todas era lo que perdía los identificadores para siempre.
    prisma.ocrToken.deleteMany({ where: { photoId: photo.id } }),
    prisma.photoExifMetadata.deleteMany({ where: { photoId: photo.id } }),
    prisma.photoAnalysisJob.deleteMany({ where: { photoId: photo.id } }),
    prisma.photo.update({
      where: { id: photo.id },
      data: {
        originalKey: tombstoneKey(photo.id, "original"),
        previewUrl: tombstoneKey(photo.id, "preview"),
        thumbWatermarkedKey: null,
        previewWatermarkedKey: null,
        storageDeletedAt: now,
        metadataDeletedAt: now,
        storageCleanupStatus: finalStatus,
        exifMetadataStatus: "SKIPPED_EXPIRED",
        analysisStatus: "DONE",
      },
    }),
  ]);

  await prisma.album.updateMany({
    where: { coverPhotoId: photo.id },
    data: { coverPhotoId: null },
  });

  return { externalOps };
}

export type PhotoRowDeleteResult = {
  deleted: boolean;
  skippedReason?: string;
  error?: string;
  errorCode?: string;
};

export async function deletePhotoRowIfAllowed(
  photoId: number,
  hasOrderItem: boolean,
  opts: { destructiveDelete: boolean }
): Promise<PhotoRowDeleteResult> {
  if (!opts.destructiveDelete) {
    return { deleted: false, skippedReason: "DESTRUCTIVE_DELETE_DISABLED" };
  }
  if (hasOrderItem) {
    return { deleted: false, skippedReason: "ORDER_ITEM_REFERENCE" };
  }

  /*
    Si quedan caras que Amazon no confirmó borradas, la foto se queda.

    Borrar la fila de `Photo` arrastra las de `FaceDetection` en cascada, y con ellas el
    `rekognitionFaceId`: la cara quedaría viva en la colección de Amazon, sin nombre y
    cobrándose todos los meses. La foto se borra en la próxima corrida, cuando Amazon
    responda.
  */
  const carasPendientes = await prisma.faceDetection.count({ where: { photoId } });
  if (carasPendientes > 0) {
    return { deleted: false, skippedReason: "PENDING_REKOGNITION_FACES" };
  }

  try {
    await prisma.photo.delete({ where: { id: photoId } });
    return { deleted: true };
  } catch (err: unknown) {
    if (isPrismaFkViolation(err)) {
      return {
        deleted: false,
        error: err instanceof Error ? err.message : String(err),
        errorCode:
          err instanceof Prisma.PrismaClientKnownRequestError ? err.code : "P2003",
      };
    }
    throw err;
  }
}

/**
 * Selfies guardadas del álbum con fotos ocultas (`hidden-selfies/…` en R2).
 *
 * Sus claves no cuelgan del prefijo del álbum, así que se buscan por los intentos
 * (`HiddenAlbumAttempt`) que todavía tienen selfie. Se limpia la clave sólo si R2
 * confirmó el borrado; si falla, queda para el cron `hidden-album-cleanup`.
 * Devuelve la cantidad de operaciones externas hechas.
 */
export async function purgeAlbumHiddenSelfies(albumId: number): Promise<number> {
  let externalOps = 0;
  const attempts = await prisma.hiddenAlbumAttempt.findMany({
    where: { albumId, selfieObjectKey: { not: null } },
    select: { id: true, selfieObjectKey: true },
  });
  for (const attempt of attempts) {
    const key = attempt.selfieObjectKey;
    if (!key) continue;
    externalOps += 1;
    try {
      await deleteFromR2(key);
    } catch (err: unknown) {
      console.warn(
        "[album-cleanup] hidden selfie delete failed",
        JSON.stringify({ albumId, attemptId: attempt.id, error: err instanceof Error ? err.message : String(err) })
      );
      continue;
    }
    await prisma.hiddenAlbumAttempt.update({
      where: { id: attempt.id },
      data: { selfieStored: false, selfieObjectKey: null, selfieExpiresAt: null },
    });
  }
  return externalOps;
}

/**
 * Selfies de compradores de packs «Todas mis fotos» que se van sumando: al limpiar el álbum
 * se borran de Rekognition y de R2 (es lo que le prometimos al comprador). Si algo falla,
 * la fila queda sin marcar y se reintenta en la próxima corrida.
 * Devuelve la cantidad de operaciones externas hechas.
 */
export async function purgeAlbumGrowingPackFaces(albumId: number): Promise<number> {
  let externalOps = 0;
  const faces = await prisma.growingPackFace.findMany({
    where: { albumId, biometricDeletedAt: null },
    select: { id: true, faceId: true, selfieKey: true },
  });
  for (const face of faces) {
    try {
      if (face.faceId) {
        externalOps += 1;
        await deleteFace(face.faceId);
      }
      if (face.selfieKey) {
        externalOps += 1;
        await deleteFromR2(face.selfieKey);
      }
    } catch (err: unknown) {
      console.warn(
        "[album-cleanup] growing pack selfie delete failed",
        JSON.stringify({ albumId, growingPackFaceId: face.id, error: err instanceof Error ? err.message : String(err) })
      );
      continue;
    }
    await prisma.growingPackFace.update({
      where: { id: face.id },
      data: { faceId: null, selfieKey: null, biometricDeletedAt: new Date(), endedAt: new Date() },
    });
  }
  return externalOps;
}
