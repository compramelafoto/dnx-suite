/**
 * Desbloqueo de la computadora por QR en álbumes con fotos ocultas.
 *
 * La computadora no puede sacar la selfie, así que muestra un QR con un código al azar
 * (`qr=<código>`). El celular que lo escanea manda ese código junto con la selfie y queda
 * anotado en el intento (`HiddenAlbumAttempt.qrSessionId`). Mientras tanto la computadora
 * pregunta si ya hay un reconocimiento con su código; cuando lo hay, recibe el mismo permiso
 * que el celular y muestra las mismas fotos.
 *
 * El código sólo lo conocen la pantalla que mostró el QR y el celular que lo leyó.
 */

/** Parámetro de la URL del QR que lleva el código. */
export const HIDDEN_ALBUM_QR_PARAM = "qr";

/** Cuánto tiempo sirve un QR desde que se muestra. */
export const HIDDEN_ALBUM_QR_SESSION_TTL_MS = 15 * 60 * 1000;

/** Cada cuánto pregunta la computadora si ya se hizo el reconocimiento. */
export const HIDDEN_ALBUM_QR_POLL_MS = 3000;

const QR_SESSION_ID_RE = /^[A-Za-z0-9_-]{32,64}$/;

/** Sólo aceptamos códigos con forma de los que generamos: largos y al azar. */
export function normalizeQrSessionId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  return QR_SESSION_ID_RE.test(v) ? v : null;
}

/** Código nuevo para el QR: 24 bytes al azar en base64url (32 caracteres). */
export function generateQrSessionId(): string {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** URL del QR: la página actual con el código agregado. */
export function buildQrUrl(currentHref: string, qrSessionId: string): string {
  const url = new URL(currentHref);
  url.searchParams.set(HIDDEN_ALBUM_QR_PARAM, qrSessionId);
  return url.toString();
}

/** Un permiso pedido por QR se entrega sólo si sigue vigente y el reconocimiento encontró fotos. */
export function canClaimQrGrant(
  attempt: { createdAt: Date; result: string } | null,
  grant: { expiresAt: Date; isRevoked: boolean } | null,
  now: Date = new Date()
): boolean {
  if (!attempt || !grant) return false;
  if (attempt.result !== "MATCH_FOUND") return false;
  if (now.getTime() - attempt.createdAt.getTime() > HIDDEN_ALBUM_QR_SESSION_TTL_MS) return false;
  if (grant.isRevoked) return false;
  return grant.expiresAt.getTime() > now.getTime();
}
