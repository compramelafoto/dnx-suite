/**
 * Dirección de respuesta propia de cada correo de campaña:
 * `respuestas+<idDelEnvío>.<firma>@compramelafoto.com`. La firma evita que alguien invente
 * direcciones para meter mensajes en la bandeja de otro fotógrafo.
 */
import { createHmac } from "node:crypto";

export const REPLY_LOCAL = "respuestas";
export const REPLY_DOMAIN = "compramelafoto.com";

function sig(sendId: string, secret: string): string {
  return createHmac("sha256", secret).update(`clf-campaign-reply:${sendId}`).digest("hex").slice(0, 12);
}

export function buildReplyAddress(sendId: string, secret: string): string {
  return `${REPLY_LOCAL}+${sendId}.${sig(sendId, secret)}@${REPLY_DOMAIN}`;
}

/** Busca entre los destinatarios una dirección de respuesta válida y devuelve el id del envío. */
export function sendIdFromRecipients(recipients: string[], secret: string): string | null {
  const re = new RegExp(`^${REPLY_LOCAL}\\+([a-z0-9]+)\\.([a-f0-9]{12})@${REPLY_DOMAIN.replace(".", "\\.")}$`, "i");
  for (const raw of recipients) {
    const addr = raw.trim().toLowerCase().replace(/^.*<([^>]+)>.*$/, "$1");
    const m = re.exec(addr);
    if (m && sig(m[1], secret) === m[2].toLowerCase()) return m[1];
  }
  return null;
}

/** Saca del texto recibido la cita del correo anterior ("El ... escribió:" y líneas con ">"). */
export function stripQuotedReply(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    if (/^\s*>/.test(line)) break;
    if (/^\s*(El|On)\s.+(escribió|wrote):\s*$/i.test(line)) break;
    if (/^-{2,}\s*(Mensaje original|Original Message)/i.test(line)) break;
    out.push(line);
  }
  const clean = out.join("\n").trim();
  return clean || text.trim();
}
