import { NextResponse } from "next/server";
import { recordarPagosPendientes } from "@/lib/bandeja/bot/recordatorio-pago-servidor";
import { recordarConsultasDeAnuncio } from "@/lib/bandeja/bot/recordatorio-anuncio-servidor";
import { reintentarAnuncios } from "@/lib/bandeja/campanas";
import { liberarVencidas } from "@/lib/bandeja/ventas/liberar";
import { recordarCoordinaciones } from "@/lib/puntos/recordatorio";
import { isAuthorizedCronRequest } from "@/lib/security/cron-auth";
import { sanitizeError } from "@/lib/payments/connect/log";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function autorizado(request: Request): boolean {
  return isAuthorizedCronRequest({
    authorizationHeader: request.headers.get("authorization"),
    allowedSecrets: [process.env.CRON_SECRET, process.env.FOTOFFICE_CRON_SECRET],
  });
}

/**
 * Recordatorio de pago del bot de WhatsApp: cada 15 minutos busca los chats con un pedido sin pagar
 * cerca del final de la ventana de 24 h y les escribe una vez. A los que consultaron un precio del
 * catálogo y no compraron, les hace un seguimiento (una vez por semana como mucho). A los que llegaron de
 * un anuncio de VHS o XV y no contestaron, les escribe a la hora y antes de las 24 h. Las consultas de
 * evento tomadas sin respuesta en 24 h vuelven a Disponibles. Devuelve sólo contadores.
 */
export async function POST(request: Request) {
  if (!autorizado(request)) {
    return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  }
  // Bandeja: las consultas de evento tomadas y sin respuesta en 24 h vuelven a Disponibles. Va primero
  // y fuera del `try` (nunca lanza): un error en otra tarea no puede dejar consultas tomadas para siempre.
  const liberadas = await liberarVencidas(new Date());
  try {
    const reporte = await recordarPagosPendientes();
    const anuncios = await recordarConsultasDeAnuncio();
    // Bandeja: volver a preguntarle a Meta la campaña de los anuncios que fallaron (una vez por día, hasta 7).
    const campanas = await reintentarAnuncios();
    // Puntos de recepción: recordar al grupo las coordinaciones sin respuesta (nunca lanza).
    const puntos = await recordarCoordinaciones();
    return NextResponse.json({ ok: true, ...reporte, anuncios, campanas, puntos: puntos.recordadas, puntosFallidos: puntos.fallidas, liberadas });
  } catch (error) {
    console.error("[fotoffice][whatsapp] fallaron los recordatorios de pago", { detalle: sanitizeError(error) });
    return NextResponse.json({ ok: false, error: "fallaron los recordatorios", liberadas }, { status: 500 });
  }
}

/** Vercel Cron usa GET. */
export async function GET(request: Request) {
  return POST(request);
}
