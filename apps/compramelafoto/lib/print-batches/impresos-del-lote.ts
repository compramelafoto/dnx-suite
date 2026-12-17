import "server-only";
import { prisma } from "@/lib/prisma";
import { secretoDeEntrega } from "@/lib/school-fulfillment/codigo-de-canje";
import { baseAppUrl } from "@/lib/school-fulfillment/entrega-url";
import type { PrintExportPlan } from "@/lib/orders/print-export/stream-print-export-zip";
import { codigoDeEntregaDePedido } from "./codigos";
import { pdfDeEtiquetas, type EtiquetaDeSobre } from "@/lib/entrega-qr/etiquetas";
import { urlDelSobre } from "@/lib/entrega-qr/presentacion";
import { pdfEtiquetaDeLote, pdfEtiquetasDeLotes, pdfRemito, textoDeContenido, type FilaDeRemito } from "./impresos";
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

/** Las etiquetas de los sobres del lote vivo, o (con `parte`) sólo de los pedidos que entraron a ese ZIP. */
async function etiquetasDeSobres(
  batchId: number,
  parte?: { planes: PrintExportPlan[] },
): Promise<EtiquetaDeSobre[] | null> {
  const secreto = secretoDeEntrega();
  if (!secreto) throw new Error(FALTA_SECRETO);
  const d = await cargar(batchId);
  if (!d) return null;
  const base = baseAppUrl();
  const entraron = parte ? new Set(parte.planes.map((p) => p.codigo)) : null;
  const filas = d.filas.filter((f) => !entraron || (f.e.albumOrderId != null && entraron.has(String(f.e.albumOrderId))));
  if (parte && filas.length === 0) return null;
  return filas.map(({ e, r, pedido, labDelPedido }) => ({
    tipo: "COMUN" as const, fotografo: d.fotografo, cliente: r.cliente, album: r.album, pedido, contenido: textoDeContenido(r.copias), lote: d.b.nombre,
    retiraCliente: e.retiraCliente, laboratorio: e.retiraCliente ? labDelPedido || d.laboratorio : d.laboratorio,
    // El respaldo con el QR del lote es defensivo: `armarLote` siempre conecta el pedido espejo.
    qrUrl: e.printOrderId != null
      ? `${base}${urlDelSobre(codigoDeEntregaDePedido(e.printOrderId, secreto))}`
      : `${base}/fotografo/impresiones?lote=${d.b.id}`,
  }));
}

/** Sobres de todo el lote vivo, o (con `parte`) sólo de los pedidos que entraron a ese ZIP. */
export async function sobresDelLote(
  batchId: number,
  parte?: { planes: PrintExportPlan[] },
): Promise<Uint8Array | null> {
  const sobres = await etiquetasDeSobres(batchId, parte);
  return sobres ? pdfDeEtiquetas(sobres) : null;
}

/**
 * Los sobres de varios lotes en un solo PDF (A4, 24 por hoja), uno detrás del otro en el orden
 * pedido: así no queda media hoja vacía por lote. null si ninguno tiene sobres.
 */
export async function sobresDeVariosLotes(batchIds: number[]): Promise<Uint8Array | null> {
  const todos: EtiquetaDeSobre[] = [];
  for (const id of batchIds) todos.push(...((await etiquetasDeSobres(id)) ?? []));
  return todos.length ? pdfDeEtiquetas(todos) : null;
}

async function datosDeEtiquetaDeLote(batchId: number) {
  const d = await cargar(batchId);
  if (!d) return null;
  return {
    lote: d.b.nombre, fotografo: d.fotografo, laboratorio: d.laboratorio, pedidos: d.filas.length,
    copias: d.filas.reduce((s, f) => s + f.r.totalCopias, 0),
    qrUrl: `${baseAppUrl()}/fotografo/impresiones?lote=${d.b.id}`,
  };
}

/** Las etiquetas de varios lotes en un solo PDF: cuatro por hoja A4. null si no hay ninguno. */
export async function etiquetasDeVariosLotes(batchIds: number[]): Promise<Uint8Array | null> {
  const datos = [];
  for (const id of batchIds) {
    const d = await datosDeEtiquetaDeLote(id);
    if (d) datos.push(d);
  }
  return datos.length ? pdfEtiquetasDeLotes(datos) : null;
}

export async function etiquetaDelLote(batchId: number): Promise<Uint8Array | null> {
  const d = await datosDeEtiquetaDeLote(batchId);
  return d ? pdfEtiquetaDeLote(d) : null;
}

function filaDeRemito(f: NonNullable<Awaited<ReturnType<typeof cargar>>>["filas"][number], fotografo: string): FilaDeRemito {
  return { pedido: f.pedido, nombre: aNombreDe(fotografo, f.r.cliente), contenido: textoDeContenido(f.r.copias), retiraCliente: f.e.retiraCliente };
}

/** Remito de todo el lote vivo, o (con `planes`) sólo de los pedidos de una parte que entraron al ZIP. */
export async function remitoDelLote(
  batchId: number,
  parte?: { planes: PrintExportPlan[]; omitidos: string[] },
): Promise<Uint8Array | null> {
  const d = await cargar(batchId);
  if (!d) return null;
  const entraron = parte ? new Set(parte.planes.map((p) => p.codigo)) : null;
  const filas = d.filas
    .filter((f) => !entraron || (f.e.albumOrderId != null && entraron.has(String(f.e.albumOrderId))))
    .map((f) => filaDeRemito(f, d.fotografo));
  return pdfRemito({ lote: d.b.nombre, fotografo: d.fotografo, laboratorio: d.laboratorio, filas, noIncluidos: parte?.omitidos });
}

/**
 * Lo que va en la carpeta de control de cada ZIP del lote, además de las fotos: el remito y los
 * sobres de los pedidos de esa parte, así quien imprime tiene las mismas etiquetas que el fotógrafo.
 * Son archivos de control: si uno falla, el ZIP sale igual sin él.
 */
export async function controlDelZip(
  batchId: number,
  parte: { planes: PrintExportPlan[]; omitidos: string[] },
): Promise<Array<{ name: string; content: Uint8Array }>> {
  const salida: Array<{ name: string; content: Uint8Array }> = [];
  try {
    const remito = await remitoDelLote(batchId, parte);
    if (remito) salida.push({ name: "REMITO.pdf", content: remito });
  } catch (e) {
    console.error("REMITO DEL ZIP ERROR >>>", e);
  }
  try {
    const sobres = await sobresDelLote(batchId, parte);
    if (sobres) salida.push({ name: "SOBRES.pdf", content: sobres });
  } catch (e) {
    console.error("SOBRES DEL ZIP ERROR >>>", e);
  }
  return salida;
}
