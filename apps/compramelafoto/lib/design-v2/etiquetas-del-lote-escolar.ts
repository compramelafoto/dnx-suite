import "server-only";
import { conCodigoDeEntrega, etiquetas, type LibritoParaProducir } from "@/lib/design-v2/produccion";
import type { PedidoDeCopias } from "@/lib/design-v2/copias-en-produccion";
import { ordenDeImpresion } from "@/lib/design-v2/produccion-reglas";
import { codigoDeCanje, secretoDeEntrega } from "@/lib/school-fulfillment/codigo-de-canje";

/**
 * El PDF de etiquetas para los sobres de un lote escolar (A4, 24 por hoja), en orden de impresión.
 * Las de la preventa llevan el QR de entrega; si el ítem no tenía código todavía, se le crea acá.
 * Los pedidos de sólo copias también se embolsan: su QR es el número del pedido de canje firmado.
 *
 * Lo usan la descarga del fotógrafo (`/api/fotografo/escolar/etiquetas`) y el ZIP del lote
 * (`zip-del-lote-escolar`), así el laboratorio recibe las mismas etiquetas. Null si no hay pedidos.
 */
export async function pdfDeEtiquetasEscolares(
  libros: LibritoParaProducir[],
  pedidos: PedidoDeCopias[],
): Promise<Uint8Array | null> {
  const conCodigo = libros.length ? await conCodigoDeEntrega(libros) : [];
  const secreto = secretoDeEntrega();
  const todos = ordenDeImpresion([
    ...conCodigo,
    ...pedidos.map((c) => ({ ...c, qrToken: secreto ? codigoDeCanje(c.orderId, secreto) : null })),
  ]);
  if (todos.length === 0) return null;
  return etiquetas(todos);
}
