/**
 * GET /api/fotografo/impresiones → { paraImprimir, lotes, laboratorios } del panel «Impresiones».
 * Lotes sin anulados; los cerrados, sólo los últimos 30 días. `?completo=1` («Imprimir y entregar»): sin
 * la ventana de 60 días, con un tope mayor y los lotes cerrados del último año. Nunca el token del lote.
 */

import { NextResponse } from "next/server";
import { datosDelPanel } from "@/lib/print-batches/panel-del-fotografo";
import { fotografoDeLaSesion, responderError } from "@/lib/print-batches/ruta-del-panel";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const yo = await fotografoDeLaSesion();
  if (yo instanceof NextResponse) return yo;
  const completo = new URL(req.url).searchParams.get("completo") === "1";
  try {
    return NextResponse.json(await datosDelPanel(yo.id, new Date(), { completo }), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return responderError("GET /api/fotografo/impresiones", err);
  }
}
