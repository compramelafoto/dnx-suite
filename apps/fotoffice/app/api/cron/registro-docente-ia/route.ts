import { NextResponse } from "next/server";
import { correrCorreccionIa, pendientesIa } from "@/lib/registro-docente/tp-ia-servidor";
import { isAuthorizedCronRequest } from "@/lib/security/cron-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** Una corrección automática puede tardar hasta 4 minutos: la función, hasta 5. */
export const maxDuration = 300;

const DURACION_MS = maxDuration * 1000;
/** Correcciones por vuelta: corren a la vez (cada una espera a la API casi todo el tiempo). */
const TOPE_POR_VUELTA = 3;

function autorizado(request: Request): boolean {
  return isAuthorizedCronRequest({
    authorizationHeader: request.headers.get("authorization"),
    allowedSecrets: [process.env.CRON_SECRET, process.env.FOTOFFICE_CRON_SECRET],
  });
}

/**
 * Registro docente: cada 5 minutos corre las correcciones automáticas que quedaron en la cola
 * (las que `after()` no alcanzó, las colgadas y los errores para reintentar). Hasta 3 a la vez,
 * todas con el mismo plazo de la función. Sin las tablas de la etapa 3 no hace nada.
 */
export async function POST(request: Request) {
  if (!autorizado(request)) return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  const inicio = Date.now();
  const plazo = inicio + DURACION_MS;
  const ids = await pendientesIa(new Date(inicio), TOPE_POR_VUELTA);
  const resultados = await Promise.all(
    ids.map(async (entregaId) => {
      try {
        const r = await correrCorreccionIa(entregaId, { plazo });
        return { entregaId, estado: r.estado as string };
      } catch (e) {
        // correrCorreccionIa no lanza; por las dudas, una no frena a las demás.
        console.error("[cron registro-docente-ia] falló una corrección", entregaId, e);
        return { entregaId, estado: "SIN_TURNO" };
      }
    }),
  );
  return NextResponse.json({ ok: true, pendientes: ids.length, resultados });
}

/** Vercel Cron usa GET. */
export async function GET(request: Request) {
  return POST(request);
}
