import { NextRequest, NextResponse } from "next/server";
import { requireDesignActor } from "@/lib/design-v2/http";
import { cargarLibritos } from "@/lib/design-v2/produccion";
import { filtroDeLibritos, respuestaDeError } from "@/lib/design-v2/produccion-http";
import { cargarPedidosDeCopias } from "@/lib/design-v2/copias-en-produccion";
import { errorDeTope, responderZipEscolar } from "@/lib/design-v2/zip-del-lote-escolar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET ?lote=… o ?ids=…&copias=… [&formato=jpg] — ZIP del lote (PDF por defecto). El armado está en
 * `lib/design-v2/zip-del-lote-escolar.ts`, el mismo que baja el laboratorio con el enlace del lote.
 */
export async function GET(req: NextRequest) {
  const actor = await requireDesignActor();
  if (actor instanceof NextResponse) return actor;
  try {
    const sp = req.nextUrl.searchParams;
    const formato = sp.get("formato") === "jpg" ? "jpg" : "pdf";
    const filtro = filtroDeLibritos({
      ids: sp.get("ids") ?? undefined,
      lote: sp.get("lote") ?? undefined,
      copias: sp.get("copias") ?? undefined,
    });
    const libros = filtro.ids || filtro.lote ? await cargarLibritos(actor, filtro) : [];
    // Pedidos de sólo copias impresas (sin librito): sus fotos van en «Copias sueltas».
    const pedidos = filtro.copias || filtro.lote ? await cargarPedidosDeCopias(actor, filtro) : [];
    if (libros.length === 0 && pedidos.length === 0) {
      return NextResponse.json({ error: "No hay nada aprobado para descargar." }, { status: 400 });
    }
    const tope = errorDeTope(formato, libros.length);
    if (tope) return NextResponse.json({ error: tope.replace("o mandalo en PDF", "o bajá el ZIP de PDF") }, { status: 400 });
    const nombre = filtro.lote ?? `Librititos ${new Date().toISOString().slice(0, 10)}`;
    return await responderZipEscolar(actor, nombre, formato, libros, pedidos);
  } catch (err) {
    return respuestaDeError(err, "zip del lote");
  }
}
