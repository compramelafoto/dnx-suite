/**
 * Bot de consultas técnicas por WhatsApp: FOTOFFICE (Bandeja) manda la charla con un fotógrafo
 * marcado por Daniel y CLF devuelve la respuesta. Protegida con
 * `Authorization: Bearer <CLF_BOT_WHATSAPP_SECRET>`; sin esa variable, no atiende a nadie.
 */
import { NextResponse } from "next/server";
import { leerPedido } from "@/lib/bot/whatsapp/pedido";
import { turnoWhatsapp } from "@/lib/bot/whatsapp/turno";
import { autorizadoSync } from "@/lib/labs/lista-compartida/reglas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const SIN_CACHE = { "Cache-Control": "no-store" };

export async function POST(req: Request) {
  if (!autorizadoSync(req.headers.get("authorization"), process.env.CLF_BOT_WHATSAPP_SECRET)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401, headers: SIN_CACHE });
  }
  const leido = leerPedido(await req.json().catch(() => null));
  if (!leido.ok) return NextResponse.json({ error: leido.error }, { status: 400, headers: SIN_CACHE });
  const r = await turnoWhatsapp(leido.pedido);
  return NextResponse.json(r, { status: 200, headers: SIN_CACHE });
}
