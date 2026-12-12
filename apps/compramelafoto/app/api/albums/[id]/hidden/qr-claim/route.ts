import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  getClientIp,
  getHiddenAlbumGrantSecret,
  hashIp,
  HIDDEN_ALBUM_GRANT_COOKIE,
  signHiddenAlbumGrantToken,
} from "@/lib/hidden-album-audit";
import {
  canClaimQrGrant,
  HIDDEN_ALBUM_QR_SESSION_TTL_MS,
  normalizeQrSessionId,
} from "@/lib/hidden-album-qr-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/albums/[id]/hidden/qr-claim  { qrSessionId }
 *
 * La computadora muestra un QR con un código al azar. Cuando el celular que lo escaneó hace el
 * reconocimiento facial con ese código, esta ruta le entrega a la computadora el mismo permiso
 * (mismas fotos y videos, mismo vencimiento). Mientras no haya reconocimiento devuelve
 * `{ ready: false }` y la computadora vuelve a preguntar.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const albumId = parseInt(id, 10);
  if (!Number.isFinite(albumId)) return NextResponse.json({ error: "ID de álbum inválido" }, { status: 400 });

  const grantSecret = getHiddenAlbumGrantSecret();
  if (!grantSecret) return NextResponse.json({ error: "No disponible en este momento." }, { status: 503 });

  const body = (await req.json().catch(() => ({}))) as { qrSessionId?: unknown };
  const qrSessionId = normalizeQrSessionId(body.qrSessionId);
  if (!qrSessionId) return NextResponse.json({ error: "Código inválido" }, { status: 400 });

  // La computadora pregunta cada 3 segundos (20 por minuto): dejamos margen y cortamos abusos.
  const ipHash = hashIp(getClientIp(req));
  const rate = checkRateLimit({ key: `hidden-qr-claim:${albumId}:${ipHash}`, limit: 60, windowMs: 60 * 1000 });
  if (!rate.allowed) return NextResponse.json({ error: "Demasiados intentos." }, { status: 429 });

  const now = new Date();
  const attempt = await prisma.hiddenAlbumAttempt.findFirst({
    where: {
      albumId,
      qrSessionId,
      result: "MATCH_FOUND",
      createdAt: { gte: new Date(now.getTime() - HIDDEN_ALBUM_QR_SESSION_TTL_MS) },
      grant: { isNot: null },
    },
    orderBy: { createdAt: "desc" },
    select: {
      createdAt: true,
      result: true,
      grant: { select: { id: true, albumId: true, expiresAt: true, isRevoked: true, allowedCount: true } },
    },
  });

  const grant = attempt?.grant ?? null;
  if (!attempt || !grant || grant.albumId !== albumId || !canClaimQrGrant(attempt, grant, now)) {
    return NextResponse.json({ ready: false });
  }

  const maxAge = Math.max(1, Math.floor((grant.expiresAt.getTime() - now.getTime()) / 1000));
  const token = signHiddenAlbumGrantToken(grantSecret, grant.id, albumId, grant.expiresAt.getTime());
  const res = NextResponse.json({ ready: true, allowedCount: grant.allowedCount });
  res.headers.set(
    "Set-Cookie",
    `${HIDDEN_ALBUM_GRANT_COOKIE}=${token}; Path=/; Max-Age=${maxAge}; SameSite=Lax; HttpOnly`
  );
  console.info("[hidden-album] computadora desbloqueada por QR", { albumId, allowedCount: grant.allowedCount });
  return res;
}
