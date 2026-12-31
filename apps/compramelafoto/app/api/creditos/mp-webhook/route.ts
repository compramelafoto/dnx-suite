import { NextResponse } from "next/server";
import { confirmArsCreditPayment } from "@/lib/credits/mp-purchase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Aviso de Mercado Pago para compras de créditos (cuenta de DNX). No confía en el cuerpo: vuelve a
 * leer el pago en Mercado Pago y acredita sólo si está aprobado. Siempre responde 200 salvo error
 * de lectura, para que Mercado Pago reintente.
 */
export async function POST(req: Request) {
  const url = new URL(req.url);
  const body = (await req.json().catch(() => null)) as { type?: string; data?: { id?: unknown }; id?: unknown } | null;
  const topic = url.searchParams.get("type") || url.searchParams.get("topic") || body?.type || "";
  if (topic && topic !== "payment") return NextResponse.json({ ok: true, note: "ignored_topic" });
  const paymentId = String(url.searchParams.get("data.id") || body?.data?.id || url.searchParams.get("id") || "").trim();
  if (!/^\d+$/.test(paymentId)) return NextResponse.json({ ok: true, note: "no_payment_id" });
  try {
    const r = await confirmArsCreditPayment(paymentId);
    return NextResponse.json({ ok: true, ...r });
  } catch {
    console.error("[creditos] webhook: no se pudo leer el pago", { paymentId });
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
