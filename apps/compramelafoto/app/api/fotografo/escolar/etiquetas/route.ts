import { NextRequest, NextResponse } from "next/server";
import { requireDesignActor } from "@/lib/design-v2/http";
import { cargarLibritos } from "@/lib/design-v2/produccion";
import { cargarPedidosDeCopias } from "@/lib/design-v2/copias-en-produccion";
import { etiquetasDelLoteEscolar } from "@/lib/design-v2/etiquetas-del-lote";
import { filtroDeLibritos, respuestaDeError } from "@/lib/design-v2/produccion-http";
import { safeFilename } from "@/lib/safe-filename";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET ?lote=… o ?ids=… — etiquetas para los sobres (A4, 24 por hoja), en orden de impresión. Las de
 * la preventa llevan el QR de entrega; si el ítem no tenía código todavía, se le crea acá.
 */
export async function GET(req: NextRequest) {
  const actor = await requireDesignActor();
  if (actor instanceof NextResponse) return actor;
  try {
    const sp = req.nextUrl.searchParams;
    const filtro = filtroDeLibritos({
      ids: sp.get("ids") ?? undefined,
      lote: sp.get("lote") ?? undefined,
      copias: sp.get("copias") ?? undefined,
    });
    const libros = filtro.ids || filtro.lote ? await cargarLibritos(actor, filtro) : [];
    // Los pedidos de sólo copias también se embolsan: su QR es el número del pedido de canje firmado.
    const copias = filtro.copias || filtro.lote ? await cargarPedidosDeCopias(actor, filtro) : [];
    const bytes = await etiquetasDelLoteEscolar(libros, copias);
    if (!bytes) return NextResponse.json({ error: "No hay pedidos para etiquetar." }, { status: 400 });
    const nombre = safeFilename(`Etiquetas ${filtro.lote ?? ""}`.trim(), "etiquetas");
    return new Response(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${nombre}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return respuestaDeError(err, "etiquetas");
  }
}
