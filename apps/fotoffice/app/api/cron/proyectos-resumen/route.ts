import { NextResponse } from "next/server";
import { enviarResumenesDelDia } from "@/lib/proyectos/avisos-equipo";
import { avanzarEventosRealizados } from "@/lib/proyectos/avance-automatico";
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
 * Resumen del día de Proyectos (etapa 3, spec 2026-12-04): a las 8 de Buenos Aires (11:00 UTC), un
 * correo a cada persona del equipo con sus trabajos atrasados, de hoy y de mañana. Devuelve sólo
 * contadores, sin datos de nadie. Antes (etapa 4), los trabajos cuyo evento ya pasó avanzan solos
 * si su circuito lo pide: así el resumen ya los muestra en su etapa nueva.
 */
export async function POST(request: Request) {
  if (!autorizado(request)) {
    return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  }
  try {
    const avance = await avanzarEventosRealizados();
    const reporte = await enviarResumenesDelDia();
    return NextResponse.json({ ok: true, ...reporte, avanzados: avance.movidos });
  } catch (error) {
    console.error("[fotoffice][proyectos] falló el resumen del día", { detalle: sanitizeError(error) });
    return NextResponse.json({ ok: false, error: "falló el resumen del día" }, { status: 500 });
  }
}

/** Vercel Cron usa GET. */
export async function GET(request: Request) {
  return POST(request);
}
