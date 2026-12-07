import { NextResponse } from "next/server";
import { procesarNovedadLab } from "@/lib/labs-compartidos/recibir";
import { isAuthorizedCronRequest } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Un laboratorio puede tener muchos estudios vinculados y cada uno es una transacción. */
export const maxDuration = 300;

const enteroPositivo = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;

/**
 * CLF avisa que un laboratorio publicó una lista nueva (`{ labId, version }`, firmado con
 * `LABS_SYNC_SECRET`). Se lee la última versión publicada y se recibe en cada estudio vinculado.
 * Sin el secreto configurado no entra nadie. Si este aviso se pierde, lo cubre el cron diario.
 */
export async function POST(request: Request) {
  const autorizado = isAuthorizedCronRequest({
    authorizationHeader: request.headers.get("authorization"),
    allowedSecrets: [process.env.LABS_SYNC_SECRET],
  });
  if (!autorizado) return NextResponse.json({ error: "no autorizado" }, { status: 401 });

  let cuerpo: unknown;
  try {
    cuerpo = await request.json();
  } catch {
    return NextResponse.json({ error: "cuerpo inválido" }, { status: 400 });
  }
  const c = cuerpo && typeof cuerpo === "object" && !Array.isArray(cuerpo) ? (cuerpo as Record<string, unknown>) : null;
  if (!c || !enteroPositivo(c.labId) || !enteroPositivo(c.version)) {
    return NextResponse.json({ error: "se espera { labId, version } enteros positivos" }, { status: 400 });
  }

  try {
    // Se procesa la versión que CLF tenga publicada ahora (la última), aunque el aviso hable de otra.
    const r = await procesarNovedadLab(c.labId);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    console.error(`[labs-compartidos] falló el aviso del lab ${c.labId} v${c.version}`, { detalle: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ ok: false, error: "falló la recepción de la lista" }, { status: 500 });
  }
}
