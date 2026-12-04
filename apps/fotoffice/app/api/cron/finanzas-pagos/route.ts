import { NextResponse } from "next/server";
import { enviarAvisosDePagos } from "@/lib/informes/aviso-pagos";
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
 * Aviso diario de pagos (Finanzas, etapa B): a las 8 de Buenos Aires (11:00 UTC), un correo al
 * dueño y a los administradores con los pagos que vencen hoy y en los próximos días. Devuelve sólo
 * contadores, sin datos de nadie.
 */
export async function POST(request: Request) {
  if (!autorizado(request)) {
    return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  }
  try {
    const reporte = await enviarAvisosDePagos();
    return NextResponse.json({ ok: true, ...reporte });
  } catch (error) {
    console.error("[fotoffice][finanzas] falló el aviso de pagos", { detalle: sanitizeError(error) });
    return NextResponse.json({ ok: false, error: "falló el aviso de pagos" }, { status: 500 });
  }
}

/** Vercel Cron usa GET. */
export async function GET(request: Request) {
  return POST(request);
}
