import { NextResponse } from "next/server";
import { enviarRecordatoriosDeCoberturas } from "@/lib/coverages/recordatorios-server";
import { isAuthorizedCronRequest } from "@/lib/security/cron-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Le recuerda la actividad a quien la va a cubrir, tres días antes.
 *
 * **Sin esto, pedir 72 horas de aviso es pedir algo imposible**: quien se ofreció hace cinco
 * semanas para un sábado de diciembre no tiene el evento en la cabeza. El correo se lo pone ahí y
 * le deja el botón para avisar que esta vez no puede, mientras todavía hay margen para acomodarse.
 *
 * Pensada para correr una vez por día, a la mañana. Es idempotente: a cada persona se le recuerda
 * cada actividad una sola vez (ver `RECORDATORIO_ENVIADO` en `events.ts`). Corre sobre todas las
 * instituciones y cada persona está aislada: una que falla no frena a las demás.
 *
 * El tope es por pasada. Lo que no entra hoy no se pierde: entra mañana, porque la ventana mira
 * cuatro días y la marca sólo se escribe cuando el correo salió.
 */
const TOPE_POR_PASADA = 200;

function autorizado(request: Request): boolean {
  return isAuthorizedCronRequest({
    authorizationHeader: request.headers.get("authorization"),
    allowedSecrets: [process.env.CRON_SECRET, process.env.FOTOFFICE_CRON_SECRET],
  });
}

export async function POST(request: Request) {
  if (!autorizado(request)) return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  try {
    const resumen = await enviarRecordatoriosDeCoberturas(TOPE_POR_PASADA);
    return NextResponse.json({ ok: true, ...resumen });
  } catch (error) {
    console.error("[coberturas][recordatorios] falló la pasada", {
      error: error instanceof Error ? error.message : "error desconocido",
    });
    return NextResponse.json({ ok: false, error: "falló la pasada" }, { status: 500 });
  }
}

/** Vercel Cron usa GET. Mismo camino, misma autorización. */
export async function GET(request: Request) {
  return POST(request);
}
