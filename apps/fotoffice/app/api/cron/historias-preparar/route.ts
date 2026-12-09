import { NextResponse } from "next/server";
import { adjuntosR2Configurado } from "@/lib/ficha/adjuntos-r2";
import { prepararHistorias } from "@/lib/historias/preparar";
import { isAuthorizedCronRequest } from "@/lib/security/cron-auth";
import { sanitizeError } from "@/lib/payments/connect/log";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Tarea diaria (07:30 de Buenos Aires) de las historias de eventos: planifica la cola de 7 días,
 * crea las dedicatorias, reprograma las atrasadas y dibuja las que salen en las próximas 48 h.
 * No publica nada. Idempotente: correrla dos veces el mismo día no duplica historias.
 */
function autorizado(request: Request): boolean {
  return isAuthorizedCronRequest({
    authorizationHeader: request.headers.get("authorization"),
    allowedSecrets: [process.env.CRON_SECRET, process.env.FOTOFFICE_CRON_SECRET],
  });
}

export async function POST(request: Request) {
  if (!autorizado(request)) return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  if (!adjuntosR2Configurado()) return NextResponse.json({ ok: true, omitido: "almacenamiento sin configurar" });
  try {
    return NextResponse.json({ ok: true, ...(await prepararHistorias(new Date())) });
  } catch (error) {
    console.error("[fotoffice][historias] falló la preparación", { detalle: sanitizeError(error) });
    return NextResponse.json({ ok: false, error: "falló la preparación de historias" }, { status: 500 });
  }
}

/** Vercel Cron usa GET. Mismo camino, misma autorización. */
export async function GET(request: Request) {
  return POST(request);
}
