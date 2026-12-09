import { NextResponse } from "next/server";
import { codigoDeError } from "@/lib/agenda/google/cliente";
import { sincronizarCoberturasConGoogle } from "@/lib/coverages/calendario-google";
import { loadWorkspacesConCalendario } from "@/lib/coverages/repository";
import { isAuthorizedCronRequest } from "@/lib/security/cron-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Publica las coberturas en el calendario de Google de cada institución que lo encendió.
 *
 * Pensada para correr cada 10 minutos. Es idempotente: una cobertura que no cambió no se vuelve a
 * escribir. Por pasada se atienden a lo sumo 25 instituciones (las que hace más que no se
 * sincronizan primero) y cada una está aislada: una que falla —cuenta desconectada, Google
 * caído— no frena a las demás. Sólo de ida, y sólo sobre el calendario que creó este módulo:
 * nunca toca los de Reservas ni el de la Agenda.
 */
const TOPE_INSTITUCIONES = 25;
/** Pasado este tiempo no se empieza otra (maxDuration es 300 s): las que quedan esperan. */
const PRESUPUESTO_MS = 240_000;

function autorizado(request: Request): boolean {
  return isAuthorizedCronRequest({
    authorizationHeader: request.headers.get("authorization"),
    allowedSecrets: [process.env.CRON_SECRET, process.env.FOTOFFICE_CRON_SECRET],
  });
}

export async function POST(request: Request) {
  if (!autorizado(request)) return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  try {
    const ids = await loadWorkspacesConCalendario(TOPE_INSTITUCIONES);
    const reportes = [];
    const inicio = Date.now();
    let sinAtender = 0;
    for (const workspaceId of ids) {
      if (Date.now() - inicio >= PRESUPUESTO_MS) {
        sinAtender += 1;
        continue;
      }
      try {
        reportes.push(await sincronizarCoberturasConGoogle(workspaceId));
      } catch (error) {
        // `sincronizarCoberturasConGoogle` ya atrapa lo suyo: esta capa garantiza que si
        // mañana lanza, esa institución no frene a las demás.
        console.error("[coberturas][google] falló la pasada de una institución", {
          codigo: codigoDeError(error),
        });
        reportes.push({ workspaceId, errores: ["ERROR"] });
      }
    }
    return NextResponse.json({ ok: true, instituciones: reportes.length, sinAtender, reportes });
  } catch (error) {
    console.error("[coberturas][google] falló la pasada", { codigo: codigoDeError(error) });
    return NextResponse.json({ ok: false, error: "falló la sincronización" }, { status: 500 });
  }
}

/** Vercel Cron usa GET. Mismo camino, misma autorización. */
export async function GET(request: Request) {
  return POST(request);
}
