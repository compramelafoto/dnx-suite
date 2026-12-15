import { NextResponse } from "next/server";
import { correrCorreccionIa, pendientesIa } from "@/lib/registro-docente/tp-ia-servidor";
import { isAuthorizedCronRequest } from "@/lib/security/cron-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** Una corrección automática puede tardar hasta 4 minutos: la función, hasta 5. */
export const maxDuration = 300;

const DURACION_MS = maxDuration * 1000;
/** Sólo se empieza otra corrección si quedan más de 250 s de función. */
const MINIMO_PARA_OTRA_MS = 250_000;
const TOPE_POR_VUELTA = 3;

function autorizado(request: Request): boolean {
  return isAuthorizedCronRequest({
    authorizationHeader: request.headers.get("authorization"),
    allowedSecrets: [process.env.CRON_SECRET, process.env.FOTOFFICE_CRON_SECRET],
  });
}

/**
 * Registro docente: cada 5 minutos corre las correcciones automáticas que quedaron en la cola
 * (las que `after()` no alcanzó, las colgadas y los errores para reintentar). De a una, mientras
 * queden más de 250 s. Sin las tablas de la etapa 3 no hace nada.
 */
export async function POST(request: Request) {
  if (!autorizado(request)) return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  const inicio = Date.now();
  const plazo = inicio + DURACION_MS;
  const ids = await pendientesIa(new Date(inicio), TOPE_POR_VUELTA);
  const resultados: { entregaId: string; estado: string }[] = [];
  for (const entregaId of ids) {
    if (plazo - Date.now() <= MINIMO_PARA_OTRA_MS) break;
    const r = await correrCorreccionIa(entregaId, { plazo });
    resultados.push({ entregaId, estado: r.estado });
  }
  return NextResponse.json({ ok: true, pendientes: ids.length, resultados });
}

/** Vercel Cron usa GET. */
export async function GET(request: Request) {
  return POST(request);
}
