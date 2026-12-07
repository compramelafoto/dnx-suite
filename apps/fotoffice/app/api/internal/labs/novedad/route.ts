import { after, NextResponse } from "next/server";
import { procesarNovedadLab } from "@/lib/labs-compartidos/recibir";
import { isAuthorizedCronRequest } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Un laboratorio puede tener muchos estudios vinculados y cada uno es una transacción: el trabajo
 *  de `after` corre dentro de este tiempo. */
export const maxDuration = 300;

const enteroPositivo = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;

/**
 * CLF avisa que un laboratorio publicó una lista nueva (`{ labId, version }`, firmado con
 * `LABS_SYNC_SECRET`). Se lee la última versión publicada y se recibe en cada estudio vinculado.
 * Sin el secreto configurado no entra nadie. Si este aviso se pierde, lo cubre el cron diario.
 *
 * Responde enseguida (202) y recibe la lista después de la respuesta: CLF espera el aviso sólo
 * unos segundos y un laboratorio con muchos estudios tarda más que eso.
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

  const { labId, version } = c;
  try {
    after(async () => {
      try {
        // Se procesa la versión que CLF tenga publicada ahora (la última), aunque el aviso hable de otra.
        await procesarNovedadLab(labId);
      } catch (e) {
        console.error(`[labs-compartidos] falló el aviso del lab ${labId} v${version}`, { detalle: e instanceof Error ? e.message : String(e) });
      }
    });
  } catch (e) {
    // Sin poder programarlo no se recibe nada ahora; lo cubre el cron diario.
    console.error(`[labs-compartidos] no se pudo programar el aviso del lab ${labId} v${version}`, { detalle: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ ok: false, error: "no se pudo programar la recepción" }, { status: 500 });
  }
  return NextResponse.json({ ok: true }, { status: 202 });
}
