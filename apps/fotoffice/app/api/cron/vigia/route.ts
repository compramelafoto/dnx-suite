import { NextResponse } from "next/server";
import { prisma } from "@repo/db";
import { sanitizeError } from "@/lib/payments/connect/log";
import { isAuthorizedCronRequest } from "@/lib/security/cron-auth";
import { correrVigia, type ReporteVigia } from "@/lib/vigia/correr";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * El vigía, cada 5 minutos (diseño 2026-12-27 §5): avisa quién espera respuesta en los espacios que
 * lo tienen encendido. Con `?contar=1` no manda ni guarda nada: dice a quién le avisaría, también
 * si está apagado (sirve para revisarlo antes de encenderlo).
 */
export async function GET(request: Request) {
  const autorizado = isAuthorizedCronRequest({
    authorizationHeader: request.headers.get("authorization"),
    allowedSecrets: [process.env.CRON_SECRET, process.env.FOTOFFICE_CRON_SECRET],
  });
  if (!autorizado) return NextResponse.json({ error: "no autorizado" }, { status: 401 });

  const soloContar = new URL(request.url).searchParams.get("contar") === "1";
  const reporte = { espacios: 0, avisos: 0, cerrados: 0, recordatorios: 0, fallidos: 0, errores: 0 };
  const detalle: NonNullable<ReporteVigia["detalle"]> = [];
  try {
    const espacios = await prisma.fotofficeVigiaAjustes.findMany({ where: soloContar ? {} : { encendido: true }, select: { workspaceId: true } });
    for (const { workspaceId } of espacios) {
      reporte.espacios++;
      try {
        const r = await correrVigia(workspaceId, new Date(), soloContar ? { soloContar } : {});
        for (const k of ["avisos", "cerrados", "recordatorios", "fallidos"] as const) reporte[k] += r[k];
        detalle.push(...(r.detalle ?? []));
      } catch (error) {
        reporte.errores++;
        console.error("[fotoffice][vigia] falló un espacio", { detalle: sanitizeError(error) });
      }
    }
  } catch (error) {
    console.error("[fotoffice][vigia] no se pudieron leer los espacios", { detalle: sanitizeError(error) });
    return NextResponse.json({ ok: false, error: "falló el vigía" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, ...reporte, ...(soloContar ? { detalle } : {}) });
}

export const POST = GET;
