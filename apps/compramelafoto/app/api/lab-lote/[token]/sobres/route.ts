/**
 * GET /api/lab-lote/:token/sobres
 *
 * Las etiquetas de los sobres del lote en PDF (las mismas que baja el fotógrafo), para el
 * laboratorio con el enlace del lote, sin cuenta. Token inválido o lote anulado: el 404 genérico.
 */

import { NextRequest, NextResponse } from "next/server";
import { loteDelLab } from "@/lib/print-batches/lote-del-lab";
import { ENLACE_INVALIDO } from "@/lib/print-batches/puerta-del-lab";
import { safeFilename } from "@/lib/safe-filename";
import { FALTA_SECRETO, sobresDelLote } from "@/lib/print-batches/impresos-del-lote";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CABECERAS = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" };
const responder = (body: unknown, status: number) => NextResponse.json(body, { status, headers: CABECERAS });

export async function GET(_req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await ctx.params;
    const encontrado = await loteDelLab(token);
    if (!encontrado) return responder({ error: ENLACE_INVALIDO }, 404);
    const pdf = await sobresDelLote(encontrado.batchId);
    if (!pdf) return responder({ error: ENLACE_INVALIDO }, 404);
    return new Response(Buffer.from(pdf), {
      headers: {
        ...CABECERAS,
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${safeFilename(`Sobres - ${encontrado.lote.nombre}`, "Sobres")}.pdf"; filename*=UTF-8''${encodeURIComponent(`Sobres - ${encontrado.lote.nombre}.pdf`)}`,
      },
    });
  } catch (err) {
    if (err instanceof Error && err.message === FALTA_SECRETO) return responder({ error: FALTA_SECRETO }, 500);
    console.error("LAB LOTE SOBRES ERROR >>>", err);
    return responder({ error: "No se pudo armar el PDF. Probá de nuevo." }, 500);
  }
}
