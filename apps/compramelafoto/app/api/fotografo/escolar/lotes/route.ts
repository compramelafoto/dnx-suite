import { NextResponse } from "next/server";
import { requireDesignActor } from "@/lib/design-v2/http";
import { listarLotes } from "@/lib/design-v2/produccion";
import { enviarLoteEscolar } from "@/lib/print-batches/lote-escolar";
import { esFormatoEscolar, FORMATO_POR_DEFECTO } from "@/lib/print-batches/lote-escolar-reglas";
import { filtroDeLibritos, respuestaDeError } from "@/lib/design-v2/produccion-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET — los lotes de impresión del fotógrafo, con cuántos van impresos y entregados. */
export async function GET() {
  const actor = await requireDesignActor();
  if (actor instanceof NextResponse) return actor;
  try {
    return NextResponse.json({ lotes: await listarLotes(actor) });
  } catch (err) {
    return respuestaDeError(err, "listar lotes");
  }
}

/**
 * POST { ids, copias, labContactId, formato, mensaje?, entregaPreferida?, fechaPrometida? } — manda a
 * imprimir los librititos aprobados y los pedidos de sólo copias elegidos: arma el lote nuevo y se lo
 * manda al laboratorio elegido, en JPG (por defecto) o PDF. Ver `enviarLoteEscolar`.
 */
export async function POST(req: Request) {
  const actor = await requireDesignActor();
  if (actor instanceof NextResponse) return actor;
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const { ids, copias } = filtroDeLibritos({ ids: body.ids, copias: body.copias });
    if (!ids?.length && !copias?.length) return NextResponse.json({ error: "Elegí al menos un pedido." }, { status: 400 });
    const labContactId = Number(body.labContactId);
    if (!Number.isInteger(labContactId) || labContactId <= 0) {
      return NextResponse.json({ error: "Elegí el laboratorio al que se lo mandás." }, { status: 400 });
    }
    const formato = body.formato == null ? FORMATO_POR_DEFECTO : body.formato;
    if (!esFormatoEscolar(formato)) return NextResponse.json({ error: "Elegí si va en JPG o en PDF." }, { status: 400 });
    const fecha = typeof body.fechaPrometida === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.fechaPrometida)
      ? new Date(`${body.fechaPrometida}T00:00:00.000Z`)
      : undefined;
    return NextResponse.json(
      await enviarLoteEscolar(actor, {
        ids: ids ?? [],
        copias: copias ?? [],
        labContactId,
        formato,
        mensaje: typeof body.mensaje === "string" ? body.mensaje.slice(0, 2000) : undefined,
        entregaPreferida: body.entregaPreferida === "ENVIA_LAB" ? "ENVIA_LAB" : "RETIRA_FOTOGRAFO",
        fechaPrometida: fecha,
      }),
    );
  } catch (err) {
    return respuestaDeError(err, "mandar lote al laboratorio");
  }
}
