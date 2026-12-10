/**
 * Firma de los avisos (webhooks) de Resend, que usa el estándar "Standard Webhooks" (Svix):
 * contenido firmado `${id}.${timestamp}.${cuerpo}` con HMAC-SHA256 y la clave `whsec_…` en base64.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

const TOLERANCE_S = 5 * 60;

export function verifyResendWebhook(p: {
  secret: string;
  id: string | null;
  timestamp: string | null;
  signature: string | null;
  body: string;
  nowSeconds?: number;
}): boolean {
  if (!p.id || !p.timestamp || !p.signature || !p.secret) return false;
  const ts = Number(p.timestamp);
  const now = p.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > TOLERANCE_S) return false;
  const key = Buffer.from(p.secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${p.id}.${p.timestamp}.${p.body}`).digest();
  return p.signature.split(" ").some((part) => {
    const [version, sig] = part.split(",");
    if (version !== "v1" || !sig) return false;
    const got = Buffer.from(sig, "base64");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}
