import crypto from "crypto";

/**
 * Token del enlace «Ver mis fotos» del correo de fotos encontradas.
 * Formato: base64url("fotos:interestId:albumId:expiresAt:firma"). Vale 30 días.
 */
const VIGENCIA_MS = 30 * 24 * 60 * 60 * 1000;

function secreto(): string {
  return process.env.BIOMETRIC_DELETION_SECRET || process.env.CRON_SECRET || "default-secret-change-in-production";
}

export function generateFacePhotosToken(interestId: number, albumId: number, now = Date.now()): string {
  const expiresAt = now + VIGENCIA_MS;
  const payload = `fotos:${interestId}:${albumId}:${expiresAt}`;
  const signature = crypto.createHmac("sha256", secreto()).update(payload).digest("hex");
  return Buffer.from(`${payload}:${signature}`).toString("base64url");
}

export function verifyFacePhotosToken(token: string, now = Date.now()): { interestId: number; albumId: number } | null {
  try {
    const parts = Buffer.from(token, "base64url").toString("utf-8").split(":");
    if (parts.length !== 5 || parts[0] !== "fotos") return null;
    const [, interestIdStr, albumIdStr, expiresAtStr, signature] = parts;
    const interestId = parseInt(interestIdStr ?? "", 10);
    const albumId = parseInt(albumIdStr ?? "", 10);
    const expiresAt = parseInt(expiresAtStr ?? "", 10);
    if (!Number.isFinite(interestId) || !Number.isFinite(albumId) || !Number.isFinite(expiresAt) || !signature) return null;
    if (now > expiresAt) return null;
    const expected = crypto.createHmac("sha256", secreto()).update(`fotos:${interestId}:${albumId}:${expiresAt}`).digest("hex");
    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return { interestId, albumId };
  } catch {
    return null;
  }
}
