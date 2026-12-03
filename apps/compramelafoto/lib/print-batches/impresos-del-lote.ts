import "server-only";
import { prisma } from "@/lib/prisma";
import { secretoDeEntrega } from "@/lib/school-fulfillment/codigo-de-canje";
import { baseAppUrl } from "@/lib/school-fulfillment/entrega-url";
import type { PrintExportPlan } from "@/lib/orders/print-export/stream-print-export-zip";
import { codigoDeEntregaDePedido } from "./codigos";
import { PDF_DE_CONTROL, entroEnLaParte, pdfsDeLaParte, type PdfDeControl } from "./partes-del-lote";
import { pdfDeSobres, pdfEtiquetaDeLote, pdfRemito, textoDeContenido, type FilaDeRemito, type SobreDePedido } from "./impresos";
import { aNombreDe, leerResumen, nombreDelFotografo } from "./puerta-del-lab";

/**
 * Arma los PDFs del lote (sobres, etiqueta, remito) con los datos de la base. Quién puede pedirlos
 * lo decide la ruta. Sólo los pedidos vivos (sin los quitados); nunca correo ni teléfono del cliente.
 */

export const FALTA_SECRETO = "Falta configurar el secreto de entrega.";
const SIN_LABORATORIO = "Sin laboratorio";

async function cargar(batchId: number) {
  const b = await prisma.printBatch.findUnique({
    where: { id: batchId },
    select: {
      id: true, nombre: true, estado: true, labContactId: true,
      photographer: { select: { name: true, companyName: true } },
      entries: {
        where: { quitadoAt: null }, orderBy: { id: "asc" },
        select: { albumOrderId: true, printOrderId: true, retiraCliente: true, pickupLabContactId: true, resumen: true },
      },
    },
  });
  if (!b || b.estado === "ANULADO") return null;
  const ids = [b.labContactId, ...b.entries.map((e) => e.pickupLabContactId)].filter((x): x is number => x != null);
  const contactos = ids.length
    ? await prisma.photographerLabContact.findMany({ where: { id: { in: ids } }, select: { id: true, nombre: true } })
    : [];
  const nombreDe = new Map(contactos.map((c) => [c.id, c.nombre.trim()]));
  const fotografo = nombreDelFotografo(b.photographer);
  const laboratorio = (b.labContactId != null && nombreDe.get(b.labContactId)) || SIN_LABORATORIO;
  const filas = b.entries.map((e) => {
    const r = leerResumen(e.resumen);
    return { e, r, pedido: r.pedido ?? e.albumOrderId ?? 0, labDelPedido: e.pickupLabContactId != null ? nombreDe.get(e.pickupLabContactId) : undefined };
  });
  return { b, fotografo, laboratorio, filas };
}

type ParteDelZip = { planes: PrintExportPlan[]; omitidos: string[] };

/** Los códigos (pedido de álbum) de los planes de una parte del ZIP, o null para todo el lote. */
const codigosDe = (parte?: ParteDelZip) => (parte ? new Set(parte.planes.map((p) => p.codigo)) : null);

/** Sobres de todo el lote vivo, o (con `parte`) sólo de los pedidos de una parte que entraron al ZIP. */
export async function sobresDelLote(batchId: number, parte?: ParteDelZip): Promise<Uint8Array | null> {
  const secreto = secretoDeEntrega();
  if (!secreto) throw new Error(FALTA_SECRETO);
  const d = await cargar(batchId);
  if (!d) return null;
  const base = baseAppUrl();
  const entraron = codigosDe(parte);
  const filas = d.filas.filter((f) => entroEnLaParte(f.e.albumOrderId, entraron));
  // En una parte sin pedidos no van sobres vacíos (sin parte, el lote sale como antes).
  if (parte && filas.length === 0) return null;
  const sobres: SobreDePedido[] = filas.map(({ e, r, pedido, labDelPedido }) => ({
    fotografo: d.fotografo, cliente: r.cliente, album: r.album, pedido, contenido: textoDeContenido(r.copias), lote: d.b.nombre,
    retiraCliente: e.retiraCliente, laboratorio: e.retiraCliente ? labDelPedido || d.laboratorio : d.laboratorio,
    // El respaldo con el QR del lote es defensivo: `armarLote` siempre conecta el pedido espejo.
    qrUrl: e.printOrderId != null
      ? `${base}/pedido/entrega/${codigoDeEntregaDePedido(e.printOrderId, secreto)}`
      : `${base}/fotografo/impresiones?lote=${d.b.id}`,
  }));
  return pdfDeSobres(sobres);
}

export async function etiquetaDelLote(batchId: number): Promise<Uint8Array | null> {
  const d = await cargar(batchId);
  if (!d) return null;
  return pdfEtiquetaDeLote({
    lote: d.b.nombre, fotografo: d.fotografo, laboratorio: d.laboratorio, pedidos: d.filas.length,
    copias: d.filas.reduce((s, f) => s + f.r.totalCopias, 0),
    qrUrl: `${baseAppUrl()}/fotografo/impresiones?lote=${d.b.id}`,
  });
}

function filaDeRemito(f: NonNullable<Awaited<ReturnType<typeof cargar>>>["filas"][number], fotografo: string): FilaDeRemito {
  return { pedido: f.pedido, nombre: aNombreDe(fotografo, f.r.cliente), contenido: textoDeContenido(f.r.copias), retiraCliente: f.e.retiraCliente };
}

/** Remito de todo el lote vivo, o (con `planes`) sólo de los pedidos de una parte que entraron al ZIP. */
export async function remitoDelLote(
  batchId: number,
  parte?: ParteDelZip,
): Promise<Uint8Array | null> {
  const d = await cargar(batchId);
  if (!d) return null;
  const entraron = codigosDe(parte);
  const filas = d.filas
    .filter((f) => entroEnLaParte(f.e.albumOrderId, entraron))
    .map((f) => filaDeRemito(f, d.fotografo));
  return pdfRemito({ lote: d.b.nombre, fotografo: d.fotografo, laboratorio: d.laboratorio, filas, noIncluidos: parte?.omitidos });
}

/**
 * Los PDF de control de una parte del ZIP (carpeta `Control/`): remito y sobres de los pedidos de la
 * parte, y en la primera parte la etiqueta del lote (ver `pdfsDeLaParte`). Así el laboratorio los
 * tiene con las fotos, sin depender de que el fotógrafo se los mande aparte.
 *
 * Son archivos de control: si uno falla (p. ej. falta el secreto de entrega para los QR de los
 * sobres), el ZIP sale igual sin ese archivo.
 */
export async function pdfsDeControlDeLaParte(
  batchId: number,
  numeroDeParte: number,
  parte: ParteDelZip,
): Promise<Array<{ name: string; content: Uint8Array }>> {
  const armar: Record<PdfDeControl, () => Promise<Uint8Array | null>> = {
    remito: () => remitoDelLote(batchId, parte),
    sobres: () => sobresDelLote(batchId, parte),
    etiqueta: () => etiquetaDelLote(batchId),
  };
  const salida: Array<{ name: string; content: Uint8Array }> = [];
  for (const cual of pdfsDeLaParte(numeroDeParte)) {
    try {
      const pdf = await armar[cual]();
      if (pdf) salida.push({ name: PDF_DE_CONTROL[cual], content: pdf });
    } catch (e) {
      console.error(`${PDF_DE_CONTROL[cual]} DEL ZIP ERROR >>>`, e);
    }
  }
  return salida;
}
