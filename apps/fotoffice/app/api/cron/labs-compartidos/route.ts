import { NextResponse } from "next/server";
import { ponerseAlDia } from "@/lib/labs-compartidos/recibir";
import { isAuthorizedCronRequest } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function autorizado(request: Request): boolean {
  return isAuthorizedCronRequest({
    authorizationHeader: request.headers.get("authorization"),
    allowedSecrets: [process.env.CRON_SECRET, process.env.FOTOFFICE_CRON_SECRET],
  });
}

/**
 * Todos los días a las 6 de Argentina: compara la versión publicada de cada laboratorio vinculado
 * con la que tiene cada estudio y trae las que faltan. Cubre los avisos de CLF que se perdieron.
 */
export async function POST(request: Request) {
  if (!autorizado(request)) return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  try {
    const r = await ponerseAlDia();
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    console.error("[labs-compartidos] falló el cron de listas compartidas", { detalle: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ ok: false, error: "falló la puesta al día" }, { status: 500 });
  }
}

/** Vercel Cron usa GET. Mismo camino, misma autorización. */
export async function GET(request: Request) {
  return POST(request);
}
