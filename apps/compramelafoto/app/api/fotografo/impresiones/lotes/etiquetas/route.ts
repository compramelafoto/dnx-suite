/**
 * GET /api/fotografo/impresiones/lotes/etiquetas?ids=1,2,3&tipo=sobres|lote
 *
 * Las etiquetas de varios lotes del fotógrafo en un solo PDF, para no gastar una hoja por lote:
 * `sobres` (A4, 24 por hoja, una por pedido) o `lote` (la etiqueta de la caja, cuatro por hoja).
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { Role } from "@/lib/prisma";
import { LoteError, loteDelFotografo } from "@/lib/print-batches/servicio";
import { etiquetasDeVariosLotes, FALTA_SECRETO, sobresDeVariosLotes } from "@/lib/print-batches/impresos-del-lote";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Tope de lotes por PDF: alcanza de sobra y evita pedidos enormes. */
const MAX_LOTES = 60;

export async function GET(req: NextRequest) {
  try {
    const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
    if (error || !user) {
      return NextResponse.json({ error: error || "No autorizado" }, { status: 401 });
    }
    const sp = req.nextUrl.searchParams;
    const tipo = sp.get("tipo") === "lote" ? "lote" : "sobres";
    const ids = [
      ...new Set(
        (sp.get("ids") ?? "")
          .split(",")
          .map((v) => Number(v.trim()))
          .filter((n) => Number.isInteger(n) && n > 0),
      ),
    ];
    if (ids.length === 0) return NextResponse.json({ error: "Marcá al menos un lote." }, { status: 400 });
    if (ids.length > MAX_LOTES) {
      return NextResponse.json({ error: `Se pueden juntar hasta ${MAX_LOTES} lotes por PDF.` }, { status: 400 });
    }
    // Sólo lotes del fotógrafo: si alguno no es suyo, no se arma nada.
    for (const id of ids) await loteDelFotografo(user.id, id);
    const pdf = tipo === "lote" ? await etiquetasDeVariosLotes(ids) : await sobresDeVariosLotes(ids);
    if (!pdf) return NextResponse.json({ error: "Los lotes marcados no tienen etiquetas para imprimir." }, { status: 404 });
    const nombre = `${tipo === "lote" ? "Etiquetas" : "Sobres"} de ${ids.length} ${ids.length === 1 ? "lote" : "lotes"}`;
    return new Response(Buffer.from(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${encodeURIComponent(nombre)}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err: unknown) {
    if (err instanceof LoteError) return NextResponse.json({ error: err.message }, { status: 404 });
    if (err instanceof Error && err.message === FALTA_SECRETO) return NextResponse.json({ error: err.message }, { status: 500 });
    console.error("ETIQUETAS VARIOS LOTES ERROR >>>", err);
    return NextResponse.json({ error: "No se pudo armar el PDF. Probá de nuevo." }, { status: 500 });
  }
}
