import "server-only";
import { codigoDeCanje, secretoDeEntrega } from "@/lib/school-fulfillment/codigo-de-canje";
import { conCodigoDeEntrega, etiquetas, type LibritoParaProducir } from "./produccion";
import type { PedidoDeCopias } from "./copias-en-produccion";
import { canjeDePreventas, textosDeContenido, type PedidoParaContenido } from "./contenido-escolar";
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
  const todos = await sobresEnOrden(libros, copias);
  if (todos.length === 0) return null;
  return etiquetas(todos);
}

/**
 * Las etiquetas de varios lotes escolares en un solo PDF (A4, 24 por hoja): cada lote en su orden de
 * impresión y un lote detrás del otro, en el orden recibido, así no se gasta media hoja por lote.
 */
export async function etiquetasDeVariosLotesEscolares(
  lotes: Array<{ libros: LibritoParaProducir[]; copias: PedidoDeCopias[] }>,
): Promise<Uint8Array | null> {
  const todos: Awaited<ReturnType<typeof sobresEnOrden>> = [];
  for (const l of lotes) todos.push(...(await sobresEnOrden(l.libros, l.copias)));
  if (todos.length === 0) return null;
  return etiquetas(todos);
}

async function sobresEnOrden(libros: LibritoParaProducir[], copias: PedidoDeCopias[]) {
  const conCodigo = libros.length ? await conCodigoDeEntrega(libros) : [];
  const secreto = secretoDeEntrega();
  // Qué lleva cada sobre: cada etiqueta es de UN librito («1 librito»); las copias y los digitales son los del
  // pedido (el sistema no guarda en qué sobre va cada uno). Igual que lo que ve quien escanea el QR (impresiones, libritos y digitales).
  const deTienda = conCodigo.filter((l) => l.preCompraItemId != null && l.albumOrderId == null && l.pedido != null);
  const canjeDeTienda = await canjeDePreventas(deTienda.map((l) => l.pedido as number));
  const pedidos: PedidoParaContenido[] = [
    ...conCodigo.map((l) =>
      l.preCompraItemId != null
        ? { canjeId: l.albumOrderId ?? (l.pedido != null ? (canjeDeTienda.get(l.pedido) ?? null) : null), libritos: 1 }
        : { canjeId: l.albumOrderId ?? null, libritos: 1 },
    ),
    ...copias.map((c) => ({ canjeId: c.orderId, libritos: 0 })),
  ];
  const textos = await textosDeContenido(pedidos);
  return ordenDeImpresion([
    ...conCodigo.map((l, i) => ({ ...l, contenido: textos[i] ?? "" })),
    ...copias.map((c, i) => ({
      ...c,
      pedido: c.orderId,
      contenido: textos[conCodigo.length + i] ?? "",
      qrToken: secreto ? codigoDeCanje(c.orderId, secreto) : null,
    })),
  ]);
}
