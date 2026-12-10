/**
 * Campañas de correo del fotógrafo (etapa 2 de créditos): reglas puras.
 * Diseño: docs/superpowers/specs/2026-12-04-clf-campanias-correo-etapa-2-design.md
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { CreditCurrency } from "@/lib/credits/ledger";

export const CAMPAIGN_PRICE_SETTING_KEY = "clf_campaign_price_per_recipient";
export const DEFAULT_CAMPAIGN_PRICE_MINOR: Record<CreditCurrency, number> = { ARS: 3000, USD: 3 };
/** Como mucho 2 campañas del mismo fotógrafo por destinatario cada 30 días. */
export const MAX_PER_RECIPIENT_30D = 2;
/** Como mucho 1 campaña por semana por fotógrafo. */
export const MIN_DAYS_BETWEEN_CAMPAIGNS = 7;
export const SUBJECT_MAX = 120;
export const BODY_MAX = 4000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function campaignsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const v = (env.CLF_CAMPAIGNS_ENABLED ?? "").trim().toLowerCase();
  return v === "1" || v === "true";
}

export function pricePerRecipient(raw: string | null | undefined, currency: CreditCurrency): number {
  try {
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const n = Number(parsed[currency]);
    if (Number.isInteger(n) && n > 0) return n;
  } catch {
    /* configuración rota: precio por defecto */
  }
  return DEFAULT_CAMPAIGN_PRICE_MINOR[currency];
}

/** Palabra suelta (sin letras pegadas antes ni después), con acentos. */
const word = (src: string) => new RegExp(`(?<!\\p{L})(?:${src})(?!\\p{L})`, "iu");

const SPAM_PATTERNS: Array<[RegExp, string]> = [
  [word("100\\s*%\\s*gratis"), "“100 % gratis”"],
  [word("gan[aá]\\s+(?:dinero|plata)"), "“ganá dinero”"],
  [word("dinero\\s+f[aá]cil"), "“dinero fácil”"],
  [word("sin\\s+riesgo"), "“sin riesgo”"],
  [word("[uú]ltima\\s+oportunidad"), "“última oportunidad”"],
  [word("actu[aá]\\s+ya"), "“actuá ya”"],
  [word("urgente"), "“urgente”"],
  [word("clic(?:k)?\\s+aqu[ií]"), "“click aquí”"],
  [word("felicitaciones,?\\s+ganaste"), "“felicitaciones, ganaste”"],
  [word("cripto(?:monedas?)?|bitcoin|criptomonedas?"), "criptomonedas"],
  [word("pr[eé]stamos?"), "préstamos"],
  [word("casino|apuestas?"), "apuestas"],
];

/** Motivos por los que el texto parece spam (vacío si está bien). */
export function spamReasons(subject: string, body: string): string[] {
  const reasons: string[] = [];
  const all = `${subject}\n${body}`;
  for (const [re, label] of SPAM_PATTERNS) if (re.test(all)) reasons.push(`Evitá ${label}.`);
  const letters = subject.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, "");
  const upper = letters.replace(/[^A-ZÁÉÍÓÚÑ]/g, "");
  if (letters.length >= 10 && upper.length / letters.length > 0.6) reasons.push("El asunto tiene demasiadas mayúsculas.");
  if ((subject.match(/!/g) ?? []).length > 1) reasons.push("Usá como mucho un signo de exclamación en el asunto.");
  if ((body.match(/!/g) ?? []).length > 6) reasons.push("El texto tiene demasiados signos de exclamación.");
  if (/\$\s?\$|€€|!!!/.test(all)) reasons.push("Evitá símbolos repetidos ($$, !!!).");
  return reasons;
}

export type CampaignDraft = { subject?: unknown; body?: unknown; buttonLabel?: unknown; buttonUrl?: unknown };
export type CleanCampaign = { subject: string; body: string; buttonLabel: string | null; buttonUrl: string | null };

/** Valida y limpia lo que escribe el fotógrafo. */
export function validateCampaign(d: CampaignDraft): { ok: true; campaign: CleanCampaign } | { ok: false; errors: string[] } {
  const subject = typeof d.subject === "string" ? d.subject.trim().replace(/\s+/g, " ") : "";
  const body = typeof d.body === "string" ? d.body.trim().replace(/\r\n/g, "\n") : "";
  const buttonLabel = typeof d.buttonLabel === "string" && d.buttonLabel.trim() ? d.buttonLabel.trim() : null;
  const buttonUrl = typeof d.buttonUrl === "string" && d.buttonUrl.trim() ? d.buttonUrl.trim() : null;
  const errors: string[] = [];
  if (subject.length < 5) errors.push("Escribí un asunto (al menos 5 letras).");
  if (subject.length > SUBJECT_MAX) errors.push(`El asunto puede tener hasta ${SUBJECT_MAX} caracteres.`);
  if (body.length < 20) errors.push("Escribí el mensaje (al menos 20 letras).");
  if (body.length > BODY_MAX) errors.push(`El mensaje puede tener hasta ${BODY_MAX} caracteres.`);
  if (buttonUrl) {
    let ok = false;
    try {
      ok = new URL(buttonUrl).protocol === "https:";
    } catch {
      ok = false;
    }
    if (!ok) errors.push("El enlace del botón tiene que empezar con https://");
    if (!buttonLabel) errors.push("Escribí el texto del botón.");
  }
  if (buttonLabel && buttonLabel.length > 40) errors.push("El texto del botón puede tener hasta 40 caracteres.");
  if (buttonLabel && !buttonUrl) errors.push("Falta el enlace del botón.");
  errors.push(...spamReasons(subject, body));
  if (errors.length) return { ok: false, errors };
  return { ok: true, campaign: { subject, body, buttonLabel, buttonUrl } };
}

/** ¿Puede mandar otra campaña? Una por semana. Devuelve desde cuándo puede, si todavía no. */
export function nextCampaignAllowedAt(lastQueuedAt: Date | null, now: Date): Date | null {
  if (!lastQueuedAt) return null;
  const next = new Date(lastQueuedAt.getTime() + MIN_DAYS_BETWEEN_CAMPAIGNS * DAY_MS);
  return next.getTime() > now.getTime() ? next : null;
}

export type ConsentForAudience = { id: string; email: string };

/**
 * Destinatarios efectivos: permisos vigentes, sin repetir correo, y sin quien ya recibió
 * `MAX_PER_RECIPIENT_30D` campañas de este fotógrafo en los últimos 30 días.
 */
export function selectRecipients(
  consents: ConsentForAudience[],
  recentSendEmails: string[],
): { recipients: ConsentForAudience[]; cappedOut: number } {
  const counts = new Map<string, number>();
  for (const e of recentSendEmails) counts.set(e.toLowerCase(), (counts.get(e.toLowerCase()) ?? 0) + 1);
  const seen = new Set<string>();
  const recipients: ConsentForAudience[] = [];
  let cappedOut = 0;
  for (const c of consents) {
    const email = c.email.trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    if ((counts.get(email) ?? 0) >= MAX_PER_RECIPIENT_30D) {
      cappedOut++;
      continue;
    }
    recipients.push({ id: c.id, email });
  }
  return { recipients, cappedOut };
}

/** Firma del enlace de baja (no se puede adivinar ni cambiar el permiso de otro). */
export function signUnsubscribe(consentId: string, secret: string): string {
  return createHmac("sha256", secret).update(`clf-news-unsub:${consentId}`).digest("base64url").slice(0, 32);
}

export function verifyUnsubscribe(consentId: string, token: string, secret: string): boolean {
  const expected = Buffer.from(signUnsubscribe(consentId, secret));
  const got = Buffer.from(String(token ?? ""));
  return expected.length === got.length && timingSafeEqual(expected, got);
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Correo con estructura fija: asunto, texto, botón y pie con las dos bajas. */
export function renderCampaignEmail(p: {
  photographerName: string;
  campaign: CleanCampaign;
  unsubscribeUrl: string;
  unsubscribeAllUrl: string;
}): { html: string; text: string } {
  const paragraphs = p.campaign.body.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean);
  const bodyHtml = paragraphs
    .map((x) => `<p style="margin:0 0 16px;line-height:1.5;">${esc(x).replace(/\n/g, "<br>")}</p>`)
    .join("");
  const button =
    p.campaign.buttonUrl && p.campaign.buttonLabel
      ? `<p style="margin:24px 0;"><a href="${esc(p.campaign.buttonUrl)}" style="background:#c27b3d;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block;">${esc(p.campaign.buttonLabel)}</a></p>`
      : "";
  const name = esc(p.photographerName);
  const footer =
    `<p style="font-size:12px;color:#6b7280;margin-top:24px;padding-top:16px;border-top:1px solid #e5e7eb;">` +
    `Recibís este correo porque aceptaste recibir novedades de ${name} al comprar en CompraMeLaFoto. ` +
    `<a href="${esc(p.unsubscribeUrl)}" style="color:#c27b3d;">No quiero más correos de ${name}</a> · ` +
    `<a href="${esc(p.unsubscribeAllUrl)}" style="color:#c27b3d;">No quiero correos de ningún fotógrafo</a></p>`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#1a1a1a;max-width:560px;margin:0 auto;">${bodyHtml}${button}${footer}</div>`;
  const text =
    `${p.campaign.body}\n\n` +
    (p.campaign.buttonUrl ? `${p.campaign.buttonLabel}: ${p.campaign.buttonUrl}\n\n` : "") +
    `---\nRecibís este correo porque aceptaste recibir novedades de ${p.photographerName} al comprar en CompraMeLaFoto.\n` +
    `Darte de baja de ${p.photographerName}: ${p.unsubscribeUrl}\n` +
    `Darte de baja de todos los fotógrafos: ${p.unsubscribeAllUrl}\n`;
  return { html, text };
}

/** Correo de prueba: igual al real, con aviso arriba y "[Prueba]" en el asunto. Los enlaces de baja no hacen nada. */
export const TEST_SENDS_PER_HOUR = 5;
export function renderCampaignTestEmail(p: { photographerName: string; campaign: CleanCampaign; homeUrl: string }): {
  subject: string;
  html: string;
  text: string;
} {
  const { html, text } = renderCampaignEmail({
    photographerName: p.photographerName,
    campaign: p.campaign,
    unsubscribeUrl: p.homeUrl,
    unsubscribeAllUrl: p.homeUrl,
  });
  const notice = "Esto es una prueba de tu campaña. Así la van a ver tus clientes (sin este aviso). No se descontaron créditos.";
  return {
    subject: `[Prueba] ${p.campaign.subject}`,
    html:
      `<div style="font-family:Arial,sans-serif;font-size:13px;background:#fef3c7;color:#92400e;padding:10px 14px;border-radius:8px;max-width:560px;margin:0 auto 16px;">${esc(notice)}</div>` +
      html,
    text: `${notice}\n\n${text}`,
  };
}

/** "Nombre vía CompraMeLaFoto" sin caracteres que rompan el encabezado. */
export function campaignFromName(photographerName: string | null | undefined): string {
  const clean = (photographerName ?? "").replace(/["<>\r\n,;]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  return clean ? `${clean} vía CompraMeLaFoto` : "CompraMeLaFoto";
}

/** Umbrales de salud de envío del fotógrafo (últimos 30 días). */
export const MAX_COMPLAINT_RATE = 0.003;
export const MAX_BOUNCE_RATE = 0.05;
export const MIN_SENT_FOR_BOUNCE_RATE = 20;

/**
 * ¿Hay que frenar las campañas del fotógrafo? Quejas de spam por encima del 0,3 % o rebotes por
 * encima del 5 % (con al menos 20 envíos, para que un rebote suelto no lo frene).
 */
export function campaignHealthBlock(stats: { sent: number; bounced: number; complained: number }): string | null {
  const { sent, bounced, complained } = stats;
  if (sent <= 0) return null;
  if (complained > 0 && complained / sent > MAX_COMPLAINT_RATE) {
    return "Tus campañas están pausadas: varios clientes marcaron tus correos como spam. Escribinos para revisarlo.";
  }
  if (sent >= MIN_SENT_FOR_BOUNCE_RATE && bounced / sent > MAX_BOUNCE_RATE) {
    return "Tus campañas están pausadas: muchos correos rebotaron. Escribinos para revisarlo.";
  }
  return null;
}

/** Créditos a devolver al cerrar una campaña: los correos que no se pudieron mandar. */
export function campaignRefundMinor(failed: number, pricePerRecipientMinor: number): number {
  return Math.max(0, failed) * Math.max(0, pricePerRecipientMinor);
}
