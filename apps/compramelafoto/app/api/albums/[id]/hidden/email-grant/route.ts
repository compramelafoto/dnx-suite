import { NextRequest, NextResponse } from "next/server";
import { prisma, HiddenAlbumAttemptResult } from "@/lib/prisma";
import { getAuthUser } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  getClientIp,
  getDeviceType,
  getHiddenAlbumGrantSecret,
  getOrCreateGuestId,
  guestIdCookieHeader,
  hashIp,
  HIDDEN_ALBUM_GRANT_COOKIE,
  signHiddenAlbumGrantToken,
  truncateUserAgent,
} from "@/lib/hidden-album-audit";
import { verifyFacePhotosToken } from "@/lib/face-matching/face-photos-token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GRANT_TTL_MS = 30 * 60 * 1000; // igual que la verificación con selfie

/**
 * POST /api/albums/[id]/hidden/email-grant  { t }
 *
 * El correo «encontramos tus fotos» lleva un enlace firmado. En un álbum con fotos ocultas ese
 * enlace caía en la pantalla de selfie y no mostraba nada. Acá el enlace abre el álbum con las
 * mismas fotos que vería con la selfie: las que coincidieron con su cara (FaceMatchEvent) y las
 * ya analizadas sin ninguna cara. Videos: ninguno (no tenemos sus coincidencias por este camino).
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const albumId = parseInt(id, 10);
  if (!Number.isFinite(albumId)) return NextResponse.json({ error: "ID de álbum inválido" }, { status: 400 });

  const grantSecret = getHiddenAlbumGrantSecret();
  if (!grantSecret) return NextResponse.json({ error: "No disponible en este momento." }, { status: 503 });

  const ip = getClientIp(req);
  const ipHash = hashIp(ip);
  const rate = checkRateLimit({ key: `hidden-email-grant:${albumId}:${ipHash}`, limit: 15, windowMs: 60 * 1000 });
  if (!rate.allowed) return NextResponse.json({ error: "Demasiados intentos. Probá en un minuto." }, { status: 429 });

  const body = (await req.json().catch(() => ({}))) as { t?: unknown };
  const parsed = typeof body.t === "string" ? verifyFacePhotosToken(body.t) : null;
  if (!parsed || parsed.albumId !== albumId) {
    return NextResponse.json({ error: "El enlace venció o no es válido. Sacate una selfie para ver tus fotos." }, { status: 401 });
  }

  const [album, interest] = await Promise.all([
    prisma.album.findUnique({ where: { id: albumId }, select: { id: true, hiddenPhotosEnabled: true } }),
    prisma.albumInterest.findFirst({
      where: {
        id: parsed.interestId,
        albumId,
        biometricDeletedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      select: { id: true },
    }),
  ]);
  if (!album?.hiddenPhotosEnabled) return NextResponse.json({ error: "Este álbum no tiene fotos ocultas" }, { status: 400 });
  if (!interest) return NextResponse.json({ error: "El enlace ya no es válido. Sacate una selfie para ver tus fotos." }, { status: 403 });

  const [matches, albumPhotos] = await Promise.all([
    prisma.faceMatchEvent.findMany({
      where: { albumInterestId: interest.id, photo: { albumId, isRemoved: false } },
      select: { photoId: true },
    }),
    prisma.photo.findMany({
      where: { albumId, isRemoved: false, analysisStatus: "DONE", faceDetections: { none: {} } },
      select: { id: true },
    }),
  ]);
  const matchedPhotoIds = [...new Set(matches.map((m) => m.photoId))];
  const noFacePhotoIds = albumPhotos.map((p) => p.id);
  const allowedPhotoIds = [...new Set([...matchedPhotoIds, ...noFacePhotoIds])];

  const user = await getAuthUser();
  const guestId = user ? undefined : getOrCreateGuestId(req);
  const attempt = await prisma.hiddenAlbumAttempt.create({
    data: {
      albumId,
      userId: user?.id ?? null,
      guestId: guestId ?? null,
      ipHash,
      userAgent: truncateUserAgent(req.headers.get("user-agent")),
      deviceType: getDeviceType(req.headers.get("user-agent")),
      result: matchedPhotoIds.length > 0 ? HiddenAlbumAttemptResult.MATCH_FOUND : HiddenAlbumAttemptResult.NO_MATCH,
      errorCode: "EMAIL_LINK",
      photosMatchedCount: matchedPhotoIds.length,
      photosNoFaceCount: noFacePhotoIds.length,
      photosVisibleTotal: allowedPhotoIds.length,
    },
  });
  const expiresAt = new Date(Date.now() + GRANT_TTL_MS);
  const grant = await prisma.hiddenAlbumGrant.create({
    data: {
      albumId,
      attemptId: attempt.id,
      userId: user?.id ?? null,
      guestId: guestId ?? null,
      expiresAt,
      allowedPhotoIds: allowedPhotoIds as unknown as object,
      allowedVideoIds: [] as unknown as object,
      allowedCount: allowedPhotoIds.length,
    },
  });

  const res = NextResponse.json({ ok: true, allowedCount: allowedPhotoIds.length, matchedCount: matchedPhotoIds.length });
  const token = signHiddenAlbumGrantToken(grantSecret, grant.id, albumId, expiresAt.getTime());
  res.headers.set(
    "Set-Cookie",
    `${HIDDEN_ALBUM_GRANT_COOKIE}=${token}; Path=/; Max-Age=${Math.floor(GRANT_TTL_MS / 1000)}; SameSite=Lax; HttpOnly`
  );
  if (!user && guestId) Object.entries(guestIdCookieHeader(guestId)).forEach(([k, v]) => res.headers.append(k, v));
  return res;
}
