/**
 * Bandeja del fotógrafo: respuestas de sus clientes a las campañas y lo que él contesta.
 * Las respuestas llegan por Resend Inbound a `respuestas+<envío>.<firma>@compramelafoto.com`.
 */
import { Prisma } from "@prisma/client";
import { Resend } from "resend";
import { prisma } from "@/lib/prisma";
import { queueEmail } from "@/lib/email-queue";
import { esCorreoDePrueba } from "@/lib/demos/identidad";
import { asuntoRespuesta, cabecerasDeHilo, type CorreoRecibido } from "@/lib/inbound-email/parse";
import { buildReplyAddress, sendIdFromRecipients, stripQuotedReply } from "./campaign-reply-address";
import { campaignFromName } from "./photographer-campaign-rules";
import { unsubscribeSecret } from "./photographer-campaigns";

const MAX_TEXT = 20_000;

/** La bandeja funciona si se reciben correos (Resend Inbound) y hay clave para firmar. */
export function inboxEnabled(): boolean {
  return Boolean(process.env.RESEND_INBOUND_WEBHOOK_SECRET?.trim() && unsubscribeSecret());
}

/** Dirección de respuesta de un envío, o null si la bandeja no está activa. */
export function replyAddressForSend(sendId: string): string | null {
  const secret = unsubscribeSecret();
  return inboxEnabled() && secret ? buildReplyAddress(sendId, secret) : null;
}

function appUrl(): string {
  return (process.env.APP_URL || "https://www.compramelafoto.com").replace(/\/$/, "");
}

/**
 * Si el correo recibido es respuesta a una campaña, lo guarda en la bandeja del fotógrafo y le
 * avisa por correo. Devuelve `false` si no es de una campaña (sigue a la bandeja del admin).
 */
export async function saveCampaignReply(c: CorreoRecibido): Promise<boolean> {
  const secret = unsubscribeSecret();
  if (!secret) return false;
  const sendId = sendIdFromRecipients([...c.to, ...c.cc], secret);
  if (!sendId) return false;
  const send = await prisma.clfPhotographerCampaignSend.findUnique({
    where: { id: sendId },
    select: { id: true, campaignId: true, photographerId: true, email: true },
  });
  if (!send) return true; // dirección válida pero envío borrado: no va a la bandeja del admin
  try {
    await prisma.clfPhotographerInboxMessage.create({
      data: {
        photographerId: send.photographerId,
        campaignId: send.campaignId,
        sendId: send.id,
        direction: "IN",
        fromEmail: c.fromEmail,
        fromName: c.fromName,
        toEmail: c.to[0] ?? "",
        subject: c.subject.slice(0, 500),
        text: stripQuotedReply(c.text).slice(0, MAX_TEXT),
        messageId: c.messageId,
        inReplyTo: c.inReplyTo,
        references: c.references.length ? c.references.join(" ") : null,
        resendId: c.resendId,
      },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return true; // ya estaba
    throw e;
  }
  const photographer = await prisma.user.findUnique({ where: { id: send.photographerId }, select: { email: true } });
  if (photographer?.email) {
    const link = `${appUrl()}/fotografo/campanias/respuestas?hilo=${send.id}`;
    const who = c.fromName ? `${c.fromName} (${c.fromEmail})` : c.fromEmail;
    const body = `${who} respondió tu campaña:\n\n${stripQuotedReply(c.text).slice(0, 1500)}\n\nRespondé desde tu panel: ${link}`;
    await queueEmail({
      to: photographer.email,
      subject: `Respuesta de ${c.fromName || c.fromEmail}: ${c.subject}`.slice(0, 200),
      body,
      htmlBody: body
        .split("\n\n")
        .map((p) => `<p>${p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>").replace(link, `<a href="${link}">${link}</a>`)}</p>`)
        .join(""),
      idempotencyKey: `campaign-reply:${c.resendId}`,
      replyTo: c.fromEmail,
    });
  }
  return true;
}

/** Conversaciones del fotógrafo, de la más reciente a la más vieja. */
export async function listInbox(photographerId: number) {
  const msgs = await prisma.clfPhotographerInboxMessage.findMany({
    where: { photographerId },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: { sendId: true, campaignId: true, direction: true, fromEmail: true, fromName: true, toEmail: true, text: true, readAt: true, createdAt: true },
  });
  const threads = new Map<string, { sendId: string; campaignId: string; contact: string; contactName: string | null; lastText: string; lastAt: string; unread: number }>();
  for (const m of msgs) {
    let t = threads.get(m.sendId);
    if (!t) {
      t = {
        sendId: m.sendId,
        campaignId: m.campaignId,
        contact: m.direction === "IN" ? m.fromEmail : m.toEmail,
        contactName: m.direction === "IN" ? m.fromName : null,
        lastText: m.text.slice(0, 160),
        lastAt: m.createdAt.toISOString(),
        unread: 0,
      };
      threads.set(m.sendId, t);
    }
    if (m.direction === "IN" && !t.contactName && m.fromName) t.contactName = m.fromName;
    if (m.direction === "IN" && !m.readAt) t.unread++;
  }
  const list = [...threads.values()];
  const subjects = await prisma.clfPhotographerCampaign.findMany({
    where: { id: { in: [...new Set(list.map((t) => t.campaignId))] } },
    select: { id: true, subject: true },
  });
  const subj = new Map(subjects.map((s) => [s.id, s.subject]));
  return list.map((t) => ({ ...t, campaignSubject: subj.get(t.campaignId) ?? "" }));
}

export async function unreadCount(photographerId: number): Promise<number> {
  return prisma.clfPhotographerInboxMessage.count({ where: { photographerId, direction: "IN", readAt: null } });
}

/** Mensajes de una conversación (marca como leídos los recibidos). */
export async function openThread(photographerId: number, sendId: string) {
  const msgs = await prisma.clfPhotographerInboxMessage.findMany({
    where: { photographerId, sendId },
    orderBy: { createdAt: "asc" },
    select: { id: true, direction: true, fromEmail: true, fromName: true, toEmail: true, subject: true, text: true, createdAt: true },
  });
  if (!msgs.length) return null;
  await prisma.clfPhotographerInboxMessage.updateMany({
    where: { photographerId, sendId, direction: "IN", readAt: null },
    data: { readAt: new Date() },
  });
  return msgs.map((m) => ({ ...m, createdAt: m.createdAt.toISOString() }));
}

/** El fotógrafo contesta desde el panel. Sale con su nombre y la misma dirección de respuesta. */
export async function replyInThread(
  photographerId: number,
  sendId: string,
  rawBody: unknown,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const body = typeof rawBody === "string" ? rawBody.trim() : "";
  if (body.length < 2) return { ok: false, error: "Escribí tu respuesta." };
  if (body.length > 5000) return { ok: false, error: "La respuesta puede tener hasta 5000 caracteres." };
  const last = await prisma.clfPhotographerInboxMessage.findFirst({
    where: { photographerId, sendId, direction: "IN" },
    orderBy: { createdAt: "desc" },
  });
  if (!last) return { ok: false, error: "No encontramos esa conversación." };
  const apiKey = process.env.RESEND_API_KEY;
  const replyTo = replyAddressForSend(sendId);
  if (!apiKey || !replyTo) return { ok: false, error: "La bandeja todavía no está configurada." };
  const p = await prisma.user.findUnique({ where: { id: photographerId }, select: { name: true, companyName: true } });
  const name = p?.companyName || p?.name || "Tu fotógrafo";
  const fromEmail = process.env.CLF_CAMPAIGNS_FROM_EMAIL?.trim() || process.env.EMAIL_FROM || "info@compramelafoto.com";
  const subject = asuntoRespuesta(last.subject);
  const html = body
    .split(/\n{2,}/)
    .map((x) => `<p style="margin:0 0 14px;line-height:1.5;">${x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>")}</p>`)
    .join("");
  // Direcciones de prueba (.test): se guarda la respuesta pero no sale ningún correo.
  const res = esCorreoDePrueba(last.fromEmail)
    ? { data: { id: null as string | null }, error: null }
    : await new Resend(apiKey).emails.send({
    from: `${campaignFromName(name)} <${fromEmail}>`,
    to: last.fromEmail,
    subject,
    text: body,
    html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#1a1a1a;">${html}</div>`,
    replyTo,
    headers: cabecerasDeHilo({ messageId: last.messageId, references: last.references }),
  });
  if (res.error) return { ok: false, error: "No pudimos mandar la respuesta. Probá de nuevo." };
  await prisma.clfPhotographerInboxMessage.create({
    data: {
      photographerId,
      campaignId: last.campaignId,
      sendId,
      direction: "OUT",
      fromEmail,
      fromName: name,
      toEmail: last.fromEmail,
      subject,
      text: body,
      resendId: res.data?.id ?? null,
    },
  });
  return { ok: true };
}
