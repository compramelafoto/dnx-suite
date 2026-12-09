import { NextResponse } from "next/server";
import { adjuntosR2Configurado } from "@/lib/ficha/adjuntos-r2";
import { publicarVencidas } from "@/lib/historias/publicar";
import { isAuthorizedCronRequest } from "@/lib/security/cron-auth";
import { sanitizeError } from "@/lib/payments/connect/log";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Publica las historias programadas que ya vencieron. Corre en los 6 horarios (10, 12, 14, 17, 19
 * y 21 de Buenos Aires) y a las 00:00 por las dedicatorias. Sólo sale algo de verdad si el
 * interruptor «Publicar» está encendido y `DNX_SOCIAL_PUBLISHER_LIVE` es "true" (lo controla
 * `publicarVencidas`).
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
    return NextResponse.json({ ok: true, ...(await publicarVencidas(new Date())) });
  } catch (error) {
    console.error("[fotoffice][historias] falló la publicación", { detalle: sanitizeError(error) });
    return NextResponse.json({ ok: false, error: "falló la publicación de historias" }, { status: 500 });
  }
}

/** Vercel Cron usa GET. Mismo camino, misma autorización. */
export async function GET(request: Request) {
  return POST(request);
}
