import { after, NextResponse } from "next/server";
import { atenderBoton, atenderRespuesta } from "@/lib/bandeja/telegram";
import { atenderBotonPunto, atenderRespuestaPunto } from "@/lib/puntos/coordinacion";
import { procesarUpdateTelegram } from "@/lib/presupuesto-automatico/telegram-webhook";
import { atenderBotonVigia } from "@/lib/vigia/telegram";
import { conexionPorId } from "@/lib/telegram/conexion";
import { ENCABEZADO_SECRETO, leerUpdate, secretoValido } from "@/lib/telegram/webhook";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** Aprobar manda el correo y el WhatsApp después de contestarle a Telegram (`after`); y la respuesta de un punto puede correr un turno entero del bot (como el webhook de WhatsApp). */
export const maxDuration = 120;

/**
 * Webhook de Telegram del presupuesto automático (spec 2026-10-25 §3). FOTOFFICE lo registra solo
 * con `setWebhook` al conectar el bot: `https://<FOTOFFICE>/api/webhooks/telegram/<id de la conexión>`.
 *
 * Cada aviso trae `X-Telegram-Bot-Api-Secret-Token` con el secreto que elegimos al registrarlo; se
 * compara contra su hash guardado. Sin conexión o con el secreto mal: 401, sin decir cuál de las dos.
 * Lo verificado se confirma enseguida con 200 y se procesa después (`after`): si Telegram no recibe
 * respuesta, reintenta, y procesar es idempotente igual.
 */
export async function POST(request: Request, { params }: { params: Promise<{ conexionId: string }> }) {
  const { conexionId } = await params;
  const conexion = await conexionPorId(conexionId);
  if (!conexion || !secretoValido(request.headers.get(ENCABEZADO_SECRETO), conexion.webhookSecretHash)) {
    return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  }
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ ok: true, ignored: true });
  }
  const update = leerUpdate(payload, { bandeja: true });
  // Grupos de los puntos de recepción (diseño 2026-12-07 §5): sus botones (`pr:`) y la respuesta a
  // «¿Qué horario le proponemos?». Lo que no es del punto sigue a la Bandeja.
  if (update.tipo === "BOTON" && update.data.startsWith("pr:")) {
    after(() => atenderBotonPunto(conexion, update));
    return NextResponse.json({ ok: true });
  }
  if (update.tipo === "RESPUESTA") {
    after(async () => {
      if (!(await atenderRespuestaPunto(conexion, update))) await atenderRespuesta(conexion, update);
    });
    return NextResponse.json({ ok: true });
  }
  // Bandeja de WhatsApp (diseño 2026-11-24 §7): responder citando y sus botones (`bj:`).
  if (update.tipo === "RESPUESTA_NO_TEXTO") {
    after(() => atenderRespuesta(conexion, update).then(() => undefined));
    return NextResponse.json({ ok: true });
  }
  // Vigía (diseño 2026-12-27 §9): aprobar, descartar o tomar desde la tarjeta (`vg:`).
  if (update.tipo === "BOTON" && update.data.startsWith("vg:")) {
    after(() => atenderBotonVigia(conexion, update).then(() => undefined));
    return NextResponse.json({ ok: true });
  }
  if (update.tipo === "BOTON" && update.data.startsWith("bj:")) {
    after(() => atenderBoton(conexion, update).then(() => undefined));
    return NextResponse.json({ ok: true });
  }
  // Lo demás: vincular el chat y aprobar cotizaciones con el botón.
  if (update.tipo !== "START" && update.tipo !== "BOTON") return NextResponse.json({ ok: true, ignored: true });
  after(() => procesarUpdateTelegram(conexion, update));
  return NextResponse.json({ ok: true });
}
