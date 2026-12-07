import "server-only";
import { codigoDeCanje, secretoDeEntrega } from "@/lib/school-fulfillment/codigo-de-canje";
import { conCodigoDeEntrega, etiquetas, type LibritoParaProducir } from "./produccion";
import type { PedidoDeCopias } from "./copias-en-produccion";
import { textoDeContenido } from "@/lib/entrega-qr/contenido";
import { ordenDeImpresion } from "./produccion-reglas";

/**
 * Las etiquetas de los sobres de un lote escolar (libritos y pedidos de sólo copias), en orden de
 * impresión. Las usan el botón «Etiquetas» y el ZIP del lote, así la imprenta recibe las mismas que
 * ve el fotógrafo. A los libritos sin código de entrega se les crea acá; los pedidos de sólo copias
 * usan el número del pedido de canje firmado. null si no hay nada que etiquetar.
 */
export async function etiquetasDelLoteEscolar(
  libros: LibritoParaProducir[],
  copias: PedidoDeCopias[],
): Promise<Uint8Array | null> {
  const conCodigo = libros.length ? await conCodigoDeEntrega(libros) : [];
  const secreto = secretoDeEntrega();
  const todos = ordenDeImpresion([
    // El librito de la tienda escolar es «1 librito»; el de un pack cobrado por fuera no trae el detalle de sus copias.
    ...conCodigo.map((l) => ({ ...l, contenido: l.preCompraItemId != null ? textoDeContenido([], 1) : "" })),
    ...copias.map((c) => ({ ...c, pedido: c.orderId, qrToken: secreto ? codigoDeCanje(c.orderId, secreto) : null })),
  ]);
  if (todos.length === 0) return null;
  return etiquetas(todos);
}
