/**
 * Campañas de correo del fotógrafo (servidor): audiencia, cobro en créditos, envío y baja.
 * Reglas puras: ./photographer-campaign-rules.ts
 */
import { Resend } from "resend";
import { prisma } from "@/lib/prisma";
import { filtrarDestinatariosDePrueba } from "@/lib/demos/identidad";
import { canAffordService, computeBalance } from "@/lib/credits/ledger";
import { addCreditMovement, listCreditMovements } from "@/lib/credits/store";
import { buildReplyAddress } from "./campaign-reply-address";
import { walletCurrencyOfUser } from "@/lib/credits/view";
import {
  CAMPAIGN_PRICE_SETTING_KEY,
  campaignFromName,
  campaignHealthBlock,
  campaignRefundMinor,
  nextCampaignAllowedAt,
  pricePerRecipient,
  renderCampaignEmail,
  renderCampaignTestEmail,
  selectRecipients,
  signUnsubscribe,
  validateCampaign,
  verifyUnsubscribe,
  type CampaignDraft,
} from "./photographer-campaign-rules";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Dirección de respuesta propia del envío (va a la bandeja del panel) si la bandeja está activa;
 * si no, null y se responde directo al correo del fotógrafo. Se arma acá para no importar la
 * bandeja (que importa este archivo).
 */
function replyAddressFor(sendId: string): string | null {
  const secret = unsubscribeSecret();
  if (!secret || !process.env.RESEND_INBOUND_WEBHOOK_SECRET?.trim()) return null;
  return buildReplyAddress(sendId, secret);
}
const SENDS_PER_RUN = Number.parseInt(process.env.CLF_CAMPAIGNS_RATE_PER_RUN ?? "40", 10);
const PAUSE_MS = 125;

export function unsubscribeSecret(): string | null {
  return process.env.CLF_CAMPAIGNS_SECRET?.trim() || process.env.CRON_SECRET?.trim() || null;
}

function appUrl(): string {
  return (process.env.APP_URL || "https://www.compramelafoto.com").replace(/\/$/, "");
}

async function activeConsents(photographerId: number) {
  return prisma.clfPhotographerNewsConsent.findMany({
    where: { photographerId, revokedAt: null },
    select: { id: true, email: true },
    orderBy: { consentedAt: "asc" },
  });
}

async function recentSendEmails(photographerId: number, now: Date) {
  const rows = await prisma.clfPhotographerCampaignSend.findMany({
    where: { photographerId, createdAt: { gte: new Date(now.getTime() - 30 * DAY_MS) }, status: { in: ["QUEUED", "SENT"] } },
    select: { email: true },
  });
  return rows.map((r) => r.email);
}

async function lastQueuedAt(photographerId: number): Promise<Date | null> {
  const last = await prisma.clfPhotographerCampaign.findFirst({
    where: { photographerId, queuedAt: { not: null } },
    orderBy: { queuedAt: "desc" },
    select: { queuedAt: true },
  });
  return last?.queuedAt ?? null;
}

/** Envíos, rebotes y quejas del fotógrafo en los últimos 30 días. */
async function sendStats(photographerId: number, now: Date) {
  const since = new Date(now.getTime() - 30 * DAY_MS);
  const rows = await prisma.clfPhotographerCampaignSend.groupBy({
    by: ["status"],
    where: { photographerId, createdAt: { gte: since }, status: { in: ["SENT", "BOUNCED", "COMPLAINED"] } },
    _count: { _all: true },
  });
  const n = (st: string) => rows.find((r) => r.status === st)?._count._all ?? 0;
  const bounced = n("BOUNCED");
  const complained = n("COMPLAINED");
  return { sent: n("SENT") + bounced + complained, bounced, complained };
}

/** Lo que ve el fotógrafo antes de mandar: a cuántos llega, cuánto cuesta y si le alcanza. */
export async function campaignOverview(photographerId: number, now = new Date()) {
  const currency = await walletCurrencyOfUser(photographerId);
  const [consents, recent, setting, movements, last, history, stats, unreadReplies] = await Promise.all([
    activeConsents(photographerId),
    recentSendEmails(photographerId, now),
    prisma.systemSettings.findUnique({ where: { key: CAMPAIGN_PRICE_SETTING_KEY } }),
    listCreditMovements(photographerId, currency),
    lastQueuedAt(photographerId),
    prisma.clfPhotographerCampaign.findMany({
      where: { photographerId },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, subject: true, status: true, recipientsCount: true, chargedMinor: true, currency: true, queuedAt: true, sentAt: true },
    }),
    sendStats(photographerId, now),
    prisma.clfPhotographerInboxMessage.count({ where: { photographerId, direction: "IN", readAt: null } }),
  ]);
  const { recipients, cappedOut } = selectRecipients(consents, recent);
  const price = pricePerRecipient(setting?.isActive ? setting.value : null, currency);
  const balance = computeBalance(movements, currency);
  const totalMinor = recipients.length * price;
  return {
    currency,
    consents: consents.length,
    recipients: recipients.length,
    cappedOut,
    pricePerRecipientMinor: price,
    totalMinor,
    balanceMinor: balance.balanceMinor,
    availableMinor: Math.max(0, balance.balanceMinor - balance.advanceDebtMinor),
    canAfford: recipients.length > 0 && canAffordService(balance, totalMinor),
    nextAllowedAt: nextCampaignAllowedAt(last, now)?.toISOString() ?? null,
    blockedReason: campaignHealthBlock(stats),
    unreadReplies,
    history: history.map((h) => ({
      ...h,
      queuedAt: h.queuedAt?.toISOString() ?? null,
      sentAt: h.sentAt?.toISOString() ?? null,
    })),
  };
}

/** Valida, cobra en créditos y deja la campaña en cola. Todo o nada. */
export async function sendPhotographerCampaign(
  photographerId: number,
  draft: CampaignDraft,
  now = new Date(),
): Promise<{ ok: true; campaignId: string; recipients: number; chargedMinor: number } | { ok: false; errors: string[] }> {
  const v = validateCampaign(draft);
  if (!v.ok) return v;
  if (!unsubscribeSecret()) return { ok: false, errors: ["Las campañas todavía no están configuradas."] };
  const ov = await campaignOverview(photographerId, now);
  if (ov.blockedReason) return { ok: false, errors: [ov.blockedReason] };
  if (ov.nextAllowedAt) {
    const when = new Date(ov.nextAllowedAt).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" });
    return { ok: false, errors: [`Podés mandar una campaña por semana. La próxima, desde el ${when}.`] };
  }
  if (ov.recipients === 0) return { ok: false, errors: ["Todavía no tenés clientes que hayan aceptado recibir novedades."] };
  if (!ov.canAfford) return { ok: false, errors: ["No te alcanzan los créditos para esta campaña."] };

  const consents = await activeConsents(photographerId);
  const { recipients } = selectRecipients(consents, await recentSendEmails(photographerId, now));
  const price = ov.pricePerRecipientMinor;
  const total = recipients.length * price;

  const campaign = await prisma.$transaction(async (tx) => {
    const c = await tx.clfPhotographerCampaign.create({
      data: {
        photographerId,
        subject: v.campaign.subject,
        body: v.campaign.body,
        buttonLabel: v.campaign.buttonLabel,
        buttonUrl: v.campaign.buttonUrl,
        status: "SENDING",
        currency: ov.currency,
        pricePerRecipientMinor: price,
        recipientsCount: recipients.length,
        chargedMinor: total,
        queuedAt: now,
      },
    });
    await tx.clfPhotographerCampaignSend.createMany({
      data: recipients.map((r) => ({ campaignId: c.id, photographerId, consentId: r.id, email: r.email })),
      skipDuplicates: true,
    });
    await tx.clfCreditMovement.create({
      data: {
        userId: photographerId,
        currency: ov.currency,
        amountMinor: -total,
        bucket: "PURCHASED",
        type: "SERVICE",
        serviceRef: `campaign:${c.id}`,
        externalRef: `campaign:${c.id}`,
        note: `Campaña de correo a ${recipients.length} clientes`,
      },
    });
    return c;
  });
  return { ok: true, campaignId: campaign.id, recipients: recipients.length, chargedMinor: total };
}

/** Manda la campaña sólo al correo del fotógrafo, gratis, para revisarla antes de pagar. */
export async function sendCampaignTest(
  photographerId: number,
  draft: CampaignDraft,
): Promise<{ ok: true; to: string } | { ok: false; errors: string[] }> {
  const v = validateCampaign(draft);
  if (!v.ok) return v;
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { ok: false, errors: ["El envío de correos no está configurado."] };
  const p = await prisma.user.findUnique({ where: { id: photographerId }, select: { name: true, companyName: true, email: true } });
  if (!p?.email) return { ok: false, errors: ["Tu cuenta no tiene un correo cargado."] };
  const photographerName = p.companyName || p.name || "Tu fotógrafo";
  const mail = renderCampaignTestEmail({ photographerName, campaign: v.campaign, homeUrl: appUrl() });
  const fromEmail = process.env.CLF_CAMPAIGNS_FROM_EMAIL?.trim() || process.env.EMAIL_FROM || "info@compramelafoto.com";
  if (filtrarDestinatariosDePrueba(p.email).enviar.length === 0) return { ok: true, to: p.email };
  const res = await new Resend(apiKey).emails.send({
    from: `${campaignFromName(photographerName)} <${fromEmail}>`,
    to: p.email,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
  });
  if (res.error) return { ok: false, errors: ["No pudimos mandar la prueba. Probá de nuevo en un rato."] };
  return { ok: true, to: p.email };
}

export function unsubscribeLinks(consentId: string): { one: string; all: string; oneClick: string } | null {
  const secret = unsubscribeSecret();
  if (!secret) return null;
  const t = signUnsubscribe(consentId, secret);
  const base = `${appUrl()}/novedades/baja?c=${encodeURIComponent(consentId)}&t=${t}`;
  return { one: base, all: `${base}&todo=1`, oneClick: `${appUrl()}/api/novedades/baja?c=${encodeURIComponent(consentId)}&t=${t}` };
}

/** Da de baja el permiso (o todos los del mismo correo). Devuelve el nombre del fotógrafo. */
export async function revokeNewsConsent(
  consentId: string,
  token: string,
  all: boolean,
): Promise<{ ok: true; photographerName: string | null; all: boolean } | { ok: false }> {
  const secret = unsubscribeSecret();
  if (!secret || !verifyUnsubscribe(consentId, token, secret)) return { ok: false };
  const consent = await prisma.clfPhotographerNewsConsent.findUnique({
    where: { id: consentId },
    select: { email: true, photographerId: true },
  });
  if (!consent) return { ok: false };
  const now = new Date();
  await prisma.clfPhotographerNewsConsent.updateMany({
    where: all ? { email: consent.email, revokedAt: null } : { id: consentId, revokedAt: null },
    data: { revokedAt: now },
  });
  const p = await prisma.user.findUnique({ where: { id: consent.photographerId }, select: { name: true, companyName: true } });
  return { ok: true, photographerName: p?.companyName || p?.name || null, all };
}

/** Manda una tanda de correos de campañas de fotógrafos. La llama el cron de campañas. */
export async function processPhotographerCampaignQueue() {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { processed: 0, errors: [] as string[] };
  const pending = await prisma.clfPhotographerCampaignSend.findMany({
    where: { status: "QUEUED" },
    orderBy: { createdAt: "asc" },
    take: SENDS_PER_RUN,
  });
  if (!pending.length) return { processed: 0, errors: [] as string[] };

  const resend = new Resend(apiKey);
  const fromEmail = process.env.CLF_CAMPAIGNS_FROM_EMAIL?.trim() || process.env.EMAIL_FROM || "info@compramelafoto.com";
  const errors: string[] = [];
  const campaigns = new Map<string, Awaited<ReturnType<typeof loadCampaign>>>();

  for (const send of pending) {
    if (!campaigns.has(send.campaignId)) campaigns.set(send.campaignId, await loadCampaign(send.campaignId));
    const c = campaigns.get(send.campaignId);
    if (!c || c.status !== "SENDING") continue;
    const fail = (error: string) =>
      prisma.clfPhotographerCampaignSend.update({
        where: { id: send.id },
        data: { status: "FAILED", error, attempts: { increment: 1 } },
      });
    const consent = await prisma.clfPhotographerNewsConsent.findUnique({
      where: { id: send.consentId },
      select: { revokedAt: true },
    });
    if (!consent || consent.revokedAt) {
      await fail("se dio de baja antes del envío");
      continue;
    }
    const links = unsubscribeLinks(send.consentId);
    if (!links) {
      errors.push("falta CLF_CAMPAIGNS_SECRET/CRON_SECRET");
      break;
    }
    if (filtrarDestinatariosDePrueba(send.email).enviar.length === 0) {
      await prisma.clfPhotographerCampaignSend.update({ where: { id: send.id }, data: { status: "SENT", sentAt: new Date(), error: "demo" } });
      continue;
    }
    const replyTo = replyAddressFor(send.id) ?? c.photographerEmail;
    const { html, text } = renderCampaignEmail({
      photographerName: c.photographerName,
      campaign: { subject: c.subject, body: c.body, buttonLabel: c.buttonLabel, buttonUrl: c.buttonUrl },
      unsubscribeUrl: links.one,
      unsubscribeAllUrl: links.all,
    });
    try {
      const res = await resend.emails.send({
        from: `${campaignFromName(c.photographerName)} <${fromEmail}>`,
        to: send.email,
        subject: c.subject,
        html,
        text,
        ...(replyTo ? { replyTo } : {}),
        headers: {
          "List-Unsubscribe": `<${links.oneClick}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      });
      if (res.error) {
        await fail(res.error.message);
        errors.push(res.error.message);
      } else {
        await prisma.clfPhotographerCampaignSend.update({
          where: { id: send.id },
          data: { status: "SENT", sentAt: new Date(), providerMessageId: res.data?.id ?? null, attempts: { increment: 1 } },
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await fail(msg);
      errors.push(msg);
    }
    await new Promise((r) => setTimeout(r, PAUSE_MS));
  }

  for (const id of new Set(pending.map((p) => p.campaignId))) {
    const queued = await prisma.clfPhotographerCampaignSend.count({ where: { campaignId: id, status: "QUEUED" } });
    if (queued === 0) {
      const closed = await prisma.clfPhotographerCampaign.updateMany({
        where: { id, status: "SENDING" },
        data: { status: "SENT", sentAt: new Date() },
      });
      if (closed.count > 0) await refundFailedSends(id);
    }
  }
  return { processed: pending.length, errors };
}

async function loadCampaign(id: string) {
  const c = await prisma.clfPhotographerCampaign.findUnique({ where: { id } });
  if (!c) return null;
  const p = await prisma.user.findUnique({ where: { id: c.photographerId }, select: { name: true, companyName: true, email: true } });
  return { ...c, photographerName: p?.companyName || p?.name || "Tu fotógrafo", photographerEmail: p?.email ?? null };
}

/** Devuelve en créditos los correos de la campaña que no se pudieron mandar (una sola vez). */
async function refundFailedSends(campaignId: string) {
  const c = await prisma.clfPhotographerCampaign.findUnique({ where: { id: campaignId } });
  if (!c) return;
  const failed = await prisma.clfPhotographerCampaignSend.count({ where: { campaignId, status: "FAILED" } });
  const amount = campaignRefundMinor(failed, c.pricePerRecipientMinor);
  if (amount <= 0) return;
  await addCreditMovement({
    userId: c.photographerId,
    currency: c.currency === "USD" ? "USD" : "ARS",
    type: "REFUND",
    amountMinor: amount,
    externalRef: `campaign-refund:${campaignId}`,
    serviceRef: `campaign:${campaignId}`,
    note: `Devolución de ${failed} correos de campaña que no se pudieron mandar`,
  });
}

/**
 * Aviso de Resend sobre un correo de campaña: rebote o queja de spam. Una queja da de baja al
 * cliente de ese fotógrafo en el acto. Devuelve si el correo era de una campaña de fotógrafo.
 */
export async function handleCampaignEmailEvent(type: string, emailId: string | null): Promise<boolean> {
  if (!emailId) return false;
  const send = await prisma.clfPhotographerCampaignSend.findFirst({
    where: { providerMessageId: emailId },
    select: { id: true, consentId: true },
  });
  if (!send) return false;
  if (type === "email.bounced") {
    await prisma.clfPhotographerCampaignSend.update({ where: { id: send.id }, data: { status: "BOUNCED" } });
  } else if (type === "email.complained") {
    await prisma.clfPhotographerCampaignSend.update({ where: { id: send.id }, data: { status: "COMPLAINED" } });
    await prisma.clfPhotographerNewsConsent.updateMany({
      where: { id: send.consentId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  return true;
}
