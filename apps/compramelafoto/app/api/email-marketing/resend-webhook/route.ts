import { NextResponse } from "next/server";
import { verifyResendWebhook } from "@/lib/email-marketing/resend-webhook-signature";
import { handleCampaignEmailEvent } from "@/lib/email-marketing/photographer-campaigns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Avisos de Resend (rebotes y quejas de spam) para las campañas de los fotógrafos.
 * Se configura en Resend → Webhooks con los eventos email.bounced y email.complained, y la clave
 * de firma en RESEND_WEBHOOK_SECRET.
 */
export async function POST(req: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET?.trim();
  if (!secret) return NextResponse.json({ ok: false, error: "no_configurado" }, { status: 503 });
  const body = await req.text();
  const valid = verifyResendWebhook({
    secret,
    id: req.headers.get("svix-id") ?? req.headers.get("webhook-id"),
    timestamp: req.headers.get("svix-timestamp") ?? req.headers.get("webhook-timestamp"),
    signature: req.headers.get("svix-signature") ?? req.headers.get("webhook-signature"),
    body,
  });
  if (!valid) return NextResponse.json({ ok: false }, { status: 401 });
  let event: { type?: string; data?: { email_id?: string } } = {};
  try {
    event = JSON.parse(body);
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const type = String(event.type ?? "");
  if (type !== "email.bounced" && type !== "email.complained") return NextResponse.json({ ok: true, ignored: true });
  const handled = await handleCampaignEmailEvent(type, event.data?.email_id ?? null);
  return NextResponse.json({ ok: true, handled });
}
