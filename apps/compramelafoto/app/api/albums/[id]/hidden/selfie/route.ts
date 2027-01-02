import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthUser } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  hashIp,
  getOrCreateGuestId,
  getDeviceType,
  getClientIp,
  truncateUserAgent,
  guestIdCookieHeader,
  HIDDEN_ALBUM_GRANT_COOKIE,
  getHiddenAlbumGrantSecret,
} from "@/lib/hidden-album-audit";
import { detectFaceBoxes, searchFacesByImage } from "@/lib/faces/rekognition";
import { buscarVariasCaras, carasPrincipales, type CajaDeCara } from "@/lib/faces/varias-caras";
import { albumPermiteSubirFoto, MAX_PERSONAS_POR_FOTO } from "@/lib/photo/subir-foto-en-vez-de-selfie";
import { FACE_SEARCH_PERSON_PHOTOS } from "@/lib/faces/face-search-limits";
import { isVideoMvpEnabled } from "@/lib/videos/video-feature-flag";
import { resolveAllowedVideoIds } from "@/lib/videos/hidden-album-videos";
import { uploadToR2, generateR2Key } from "@/lib/r2-client";
import { HiddenAlbumAttemptResult, HiddenAlbumDeviceType } from "@/lib/prisma";
import crypto from "crypto";
import {
  BIOMETRIC_CONSENT_FIELD,
  validateBiometricConsentField,
} from "@/lib/legal/biometric-consent-check";
import { effectiveHiddenSelfieRetentionDays } from "@/lib/albums/hidden-selfie-retention";
import {
  buildHiddenSelfieDeletionPath,
  getHiddenSelfieDeletionSecret,
  signHiddenSelfieDeletionToken,
} from "@/lib/hidden-album-selfie-deletion";
import { normalizeQrSessionId } from "@/lib/hidden-album-qr-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GRANT_TTL_MS = 30 * 60 * 1000; // 30 min
const SELFIE_MAX_BYTES = 10 * 1024 * 1024; // 10MB

/** Extrae los bytes de la selfie desde un FormData ya leído (evita leer el body dos veces). */
function getSelfieImageFromForm(form: FormData): Promise<Buffer> {
  const file = form.get("selfie") || form.get("file");
  if (file && file instanceof File) {
    return file.arrayBuffer().then((ab) => Buffer.from(ab));
  }
  throw new Error("Se requiere campo 'selfie' o 'file' con la imagen");
}

function signGrantToken(secret: string, grantId: string, albumId: number, expiresAt: number): string {
  const payload = `${grantId}:${albumId}:${expiresAt}`;
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  return Buffer.from(`${payload}:${sig}`).toString("base64url");
}

/**
 * POST /api/albums/[id]/hidden/selfie
 * Verificación por selfie para álbum con fotos ocultas. Crea attempt (auditoría) y grant (autorización).
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const startTotal = Date.now();
  const { id } = await Promise.resolve(params);
  const albumId = parseInt(id, 10);
  if (!Number.isFinite(albumId)) {
    return NextResponse.json({ error: "ID de álbum inválido" }, { status: 400 });
  }
  const grantSecret = getHiddenAlbumGrantSecret();
  if (!grantSecret) {
    console.error("[hidden-album] falta HIDDEN_ALBUM_GRANT_SECRET/CRON_SECRET: no se otorgan permisos");
    return NextResponse.json(
      { error: "La verificación por selfie no está disponible en este momento." },
      { status: 503 }
    );
  }

  // Clonar la request y leer el body solo del clone (evita que middleware/framework consuma el body antes)
  const contentType = req.headers.get("content-type") || "";
  let qrSessionId: string | null = null;
  let consentValue: unknown = null;
  let imageBytes: Buffer;
  try {
    if (contentType.includes("multipart/form-data")) {
      const reqToRead = req.clone();
      const form = await reqToRead.formData();
      // Código del QR de la computadora: si viene, la computadora recibe el mismo permiso.
      qrSessionId = normalizeQrSessionId(form.get("qrSessionId")?.toString());
      consentValue = form.get(BIOMETRIC_CONSENT_FIELD)?.toString() ?? null;
      // Consentimiento antes de leer la imagen: sin él no se procesa nada.
      const consentCheck = validateBiometricConsentField(consentValue);
      if (!consentCheck.ok) {
        return NextResponse.json({ error: consentCheck.error, code: "BIOMETRIC_CONSENT_REQUIRED" }, { status: 400 });
      }
      imageBytes = await getSelfieImageFromForm(form);
    } else {
      const reqToRead = req.clone();
      const body = await reqToRead.json();
      consentValue = body?.[BIOMETRIC_CONSENT_FIELD] ?? null;
      const consentCheck = validateBiometricConsentField(consentValue);
      if (!consentCheck.ok) {
        return NextResponse.json({ error: consentCheck.error, code: "BIOMETRIC_CONSENT_REQUIRED" }, { status: 400 });
      }
      const url = body?.imageUrl?.trim?.();
      if (!url) {
        return NextResponse.json({ error: "Se requiere multipart con 'selfie' o JSON con imageUrl" }, { status: 400 });
      }
      const r = await fetch(url);
      if (!r.ok) throw new Error("No se pudo descargar la imagen");
      imageBytes = Buffer.from(await r.arrayBuffer());
    }
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message?.includes("already been read") ? "Error al leer la imagen. Intentá de nuevo." : e?.message || "Se requiere la selfie." },
      { status: 400 }
    );
  }

  if (imageBytes.length > SELFIE_MAX_BYTES) {
    return NextResponse.json({ error: "La imagen no puede superar 10 MB" }, { status: 400 });
  }

  const user = await getAuthUser();
  const ip = getClientIp(req);
  const ipHash = hashIp(ip);
  const userAgent = truncateUserAgent(req.headers.get("user-agent"));
  const deviceType: HiddenAlbumDeviceType = getDeviceType(req.headers.get("user-agent"));
  const guestId = user ? undefined : getOrCreateGuestId(req);
  const userId = user?.id ?? null;

  const album = await prisma.album.findUnique({
    where: { id: albumId },
    select: { id: true, userId: true, hiddenPhotosEnabled: true, hiddenSelfieRetentionDays: true },
  });

  if (!album) {
    return NextResponse.json({ error: "Álbum no encontrado" }, { status: 404 });
  }
  if (!album.hiddenPhotosEnabled) {
    return NextResponse.json({ error: "Este álbum no tiene fotos ocultas por selfie" }, { status: 400 });
  }

  // 1) Crear attempt al inicio (estado provisional)
  const attempt = await prisma.hiddenAlbumAttempt.create({
    data: {
      albumId,
      userId,
      guestId: guestId ?? null,
      qrSessionId,
      ipHash,
      userAgent,
      deviceType,
      result: HiddenAlbumAttemptResult.ERROR,
      facesInSelfieCount: 0,
    },
  });

  // 2) Rate limit (por album + ip hash)
  const rate = checkRateLimit({
    key: `hidden-selfie:${albumId}:${ipHash}`,
    limit: 15,
    windowMs: 60 * 1000,
  });
  if (!rate.allowed) {
    await prisma.hiddenAlbumAttempt.update({
      where: { id: attempt.id },
      data: { result: HiddenAlbumAttemptResult.RATE_LIMITED },
    });
    return NextResponse.json(
      { error: "Demasiados intentos. Intentá de nuevo en un minuto." },
      { status: 429 }
    );
  }

  const u8 = new Uint8Array(imageBytes);

  // 3) Validar sesión QR (stub: si en el futuro hay expiración, setear EXPIRED_SESSION)
  // if (qrSessionId && isExpired(qrSessionId)) { ... result: EXPIRED_SESSION; return 403; }

  // 4) Contar caras en la selfie. Donde se puede buscar a varias personas, la gente del fondo no cuenta.
  const variasPersonas = albumPermiteSubirFoto(albumId);
  const maxCaras = variasPersonas ? MAX_PERSONAS_POR_FOTO : 1;
  let deteccion: { imagen: Uint8Array; cajas: CajaDeCara[] };
  let caras: CajaDeCara[];
  try {
    deteccion = await detectFaceBoxes(u8);
    caras = variasPersonas ? carasPrincipales(deteccion.cajas) : deteccion.cajas;
  } catch (err: any) {
    await prisma.hiddenAlbumAttempt.update({
      where: { id: attempt.id },
      data: {
        result: HiddenAlbumAttemptResult.ERROR,
        errorCode: "DETECT_FACES_FAILED",
        errorMessage: String(err?.message ?? err).slice(0, 512),
        durationMs: Date.now() - startTotal,
      },
    });
    return NextResponse.json(
      { error: "Error al analizar la imagen" },
      { status: 500 }
    );
  }

  const faceCount = caras.length;

  if (faceCount === 0) {
    await prisma.hiddenAlbumAttempt.update({
      where: { id: attempt.id },
      data: {
        result: HiddenAlbumAttemptResult.NO_FACE,
        facesInSelfieCount: 0,
        durationMs: Date.now() - startTotal,
      },
    });
    return NextResponse.json(
      { error: "No se detectó ninguna cara. Asegurate de que se vea tu rostro." },
      { status: 400 }
    );
  }

  if (faceCount > maxCaras) {
    await prisma.hiddenAlbumAttempt.update({
      where: { id: attempt.id },
      data: {
        result: HiddenAlbumAttemptResult.MULTIPLE_FACES,
        facesInSelfieCount: faceCount,
        durationMs: Date.now() - startTotal,
      },
    });
    return NextResponse.json(
      {
        error: variasPersonas
          ? `En la foto se ven ${faceCount} personas y se pueden buscar hasta ${maxCaras} por vez. Recortala o elegí otra.`
          : "Se detectó más de una cara. Por favor subí una selfie solo con tu rostro.",
      },
      { status: 400 }
    );
  }

  // 5) Buscar coincidencias en la colección y armar allowedPhotoIds. Con varias personas alcanza
  // con que aparezca cualquiera de ellas.
  let matches: { rekognitionFaceId: string; similarity?: number | null }[];
  try {
    matches =
      faceCount === 1
        ? await searchFacesByImage(u8, FACE_SEARCH_PERSON_PHOTOS)
        : await buscarVariasCaras(deteccion.imagen, caras, deteccion.cajas, (recorte) =>
            searchFacesByImage(recorte, FACE_SEARCH_PERSON_PHOTOS)
          );
  } catch (err: any) {
    await prisma.hiddenAlbumAttempt.update({
      where: { id: attempt.id },
      data: {
        result: HiddenAlbumAttemptResult.ERROR,
        errorCode: "SEARCH_FACES_FAILED",
        errorMessage: String(err?.message ?? err).slice(0, 512),
        facesInSelfieCount: faceCount,
        durationMs: Date.now() - startTotal,
      },
    });
    return NextResponse.json(
      { error: "Error al buscar coincidencias" },
      { status: 500 }
    );
  }

  const matchFaceIds = new Set(matches.map((m) => m.rekognitionFaceId));
  const bestMatchConfidence =
    matches.length > 0
      ? Math.max(...matches.map((m) => m.similarity ?? 0))
      : null;

  // Fotos del álbum no eliminadas
  const albumPhotos = await prisma.photo.findMany({
    where: { albumId, isRemoved: false },
    select: { id: true, analysisStatus: true },
  });
  const allPhotoIds = albumPhotos.map((p) => p.id);

  // Caras indexadas por foto en este álbum
  const detections = await prisma.faceDetection.findMany({
    where: {
      photoId: { in: allPhotoIds },
      rekognitionFaceId: { in: [...matchFaceIds] },
    },
    select: { photoId: true },
  });
  const matchedPhotoIds = [...new Set(detections.map((d) => d.photoId))];

  const photosWithFace = await prisma.faceDetection.findMany({
    where: { photoId: { in: allPhotoIds } },
    select: { photoId: true },
  });
  const photoIdsWithFace = new Set(photosWithFace.map((d) => d.photoId));
  // Solo fotos ya analizadas sin rostro (DONE). Las pendientes de análisis no se exponen.
  const noFacePhotoIds = albumPhotos
    .filter((p) => p.analysisStatus === "DONE" && !photoIdsWithFace.has(p.id))
    .map((p) => p.id);
  const pendingAnalysisCount = albumPhotos.filter(
    (p) => p.analysisStatus === "PENDING" || p.analysisStatus === "PROCESSING"
  ).length;

  const allowedPhotoIds = [...new Set<number>([...noFacePhotoIds, ...matchedPhotoIds])];
  const photosNoFaceCount = noFacePhotoIds.length;
  const photosMatchedCount = matchedPhotoIds.length;
  const photosVisibleTotal = allowedPhotoIds.length;

  const result: HiddenAlbumAttemptResult =
    photosMatchedCount > 0
      ? HiddenAlbumAttemptResult.MATCH_FOUND
      : HiddenAlbumAttemptResult.NO_MATCH;

  if (pendingAnalysisCount > 0 && photosMatchedCount === 0 && noFacePhotoIds.length === 0) {
    await prisma.hiddenAlbumAttempt.update({
      where: { id: attempt.id },
      data: {
        result: HiddenAlbumAttemptResult.ERROR,
        errorCode: "ANALYSIS_PENDING",
        errorMessage: "Fotos en procesamiento",
        facesInSelfieCount: faceCount,
        durationMs: Date.now() - startTotal,
      },
    });
    return NextResponse.json(
      {
        error:
          "Las fotos del álbum se están procesando. Esperá unos minutos y volvé a intentar el reconocimiento facial.",
        code: "ANALYSIS_PENDING",
      },
      { status: 503 }
    );
  }

  const expiresAt = new Date(Date.now() + GRANT_TTL_MS);
  // 5.b) Los videos que esta persona puede ver, con el mismo criterio que las
  // fotos: donde fue reconocida, más los que no tienen ninguna cara. Lo que no
  // se analizó todavía queda afuera: podría tener a cualquiera.
  let allowedVideoIds: number[] = [];
  try {
    if (isVideoMvpEnabled()) {
      const videosDelAlbum = await prisma.videoAsset.findMany({
        where: { albumId, isRemoved: false, expiresAt: { gt: new Date() } },
        select: {
          id: true,
          frames: {
            select: {
              analysisStatus: true,
              faces: { select: { rekognitionFaceId: true } },
            },
          },
        },
      });

      const resumen = videosDelAlbum.map((v) => ({
        videoId: v.id,
        hasAnalyzedFrames: v.frames.some((f) => f.analysisStatus === "DONE"),
        faceIds: v.frames.flatMap((f) => f.faces.map((c) => c.rekognitionFaceId)),
      }));

      const r = resolveAllowedVideoIds(resumen, [...matchFaceIds]);
      allowedVideoIds = r.allowedVideoIds;

      console.info("[hidden-album] videos habilitados por la selfie", {
        albumId,
        reconocidos: r.matchedCount,
        sinCaras: r.noFaceCount,
        sinAnalizar: r.pendingCount,
      });
    }
  } catch (err: unknown) {
    // Si esto falla, el permiso se crea sin videos: mejor no mostrar ninguno
    // que arriesgarse a mostrar los de otra persona.
    console.error("[hidden-album] no se pudieron resolver los videos", {
      albumId,
      error: err instanceof Error ? err.message : String(err),
    });
    allowedVideoIds = [];
  }

  const durationMs = Date.now() - startTotal;

  // 6) Crear grant y vincular al attempt
  const grant = await prisma.hiddenAlbumGrant.create({
    data: {
      albumId,
      attemptId: attempt.id,
      userId,
      guestId: guestId ?? null,
      expiresAt,
      allowedPhotoIds: allowedPhotoIds as unknown as object,
      allowedVideoIds: allowedVideoIds as unknown as object,
      allowedCount: allowedPhotoIds.length,
    },
  });

  // 7) Completar attempt
  await prisma.hiddenAlbumAttempt.update({
    where: { id: attempt.id },
    data: {
      result,
      bestMatchConfidence,
      matchedFacesCount: matches.length,
      photosNoFaceCount,
      photosMatchedCount,
      photosVisibleTotal,
      facesInSelfieCount: faceCount,
      durationMs,
    },
  });

  // 8) Retención de selfie (opcional)
  let selfieObjectKey: string | null = null;
  let selfieExpiresAt: Date | null = null;
  // Tope de 90 días aunque el álbum tenga guardado un valor mayor (configuraciones viejas).
  const retentionDays = effectiveHiddenSelfieRetentionDays(album.hiddenSelfieRetentionDays);
  if (retentionDays > 0) {
    try {
      const key = generateR2Key(`selfie-${attempt.id}.jpg`, "hidden-selfies");
      await uploadToR2(imageBytes, key, "image/jpeg");
      selfieExpiresAt = new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000);
      selfieObjectKey = key;
      await prisma.hiddenAlbumAttempt.update({
        where: { id: attempt.id },
        data: {
          selfieStored: true,
          selfieObjectKey: key,
          selfieExpiresAt,
        },
      });
    } catch (r2Err: any) {
      console.error("Error guardando selfie en R2:", r2Err);
      // No fallar la respuesta; el attempt ya está creado
    }
  }

  // 9) Si la selfie quedó guardada, enlace firmado para que la persona la borre cuando quiera.
  let selfieDeletionUrl: string | null = null;
  if (selfieObjectKey && selfieExpiresAt) {
    const deletionSecret = getHiddenSelfieDeletionSecret();
    if (deletionSecret) {
      const deletionToken = signHiddenSelfieDeletionToken({
        attemptId: attempt.id,
        albumId,
        // Margen de 2 días: el cron de limpieza corre una vez por día.
        expiresAtMs: selfieExpiresAt.getTime() + 2 * 24 * 60 * 60 * 1000,
        secret: deletionSecret,
      });
      selfieDeletionUrl = buildHiddenSelfieDeletionPath(albumId, deletionToken);
    } else {
      console.error(
        "[hidden-album] selfie guardada sin enlace de borrado: falta BIOMETRIC_DELETION_SECRET/CRON_SECRET",
        { albumId, attemptId: attempt.id },
      );
    }
  }

  const token = signGrantToken(grantSecret, grant.id, albumId, expiresAt.getTime());
  const res = NextResponse.json({
    grantId: grant.id,
    expiresAt: expiresAt.toISOString(),
    allowedPhotoIds,
    allowedCount: allowedPhotoIds.length,
    /** Fotos donde se reconoció su cara (sin contar las que no tienen caras). 0 = ofrecer «avisame». */
    matchedCount: photosMatchedCount,
    /** Cuántas personas se buscaron con la foto. */
    peopleCount: faceCount,
    selfieStored: Boolean(selfieObjectKey),
    selfieExpiresAt: selfieExpiresAt ? selfieExpiresAt.toISOString() : null,
    selfieDeletionUrl,
  });
  res.headers.set(
    "Set-Cookie",
    `${HIDDEN_ALBUM_GRANT_COOKIE}=${token}; Path=/; Max-Age=${Math.floor(GRANT_TTL_MS / 1000)}; SameSite=Lax; HttpOnly`
  );
  if (!user && guestId) {
    Object.entries(guestIdCookieHeader(guestId)).forEach(([k, v]) => res.headers.append(k, v));
  }
  return res;
}
