import "server-only";
import { codigoDeCanje, secretoDeEntrega } from "@/lib/school-fulfillment/codigo-de-canje";
import { conCodigoDeEntrega, etiquetas, type LibritoParaProducir } from "./produccion";
import type { PedidoDeCopias } from "./copias-en-produccion";
import { prisma } from "@/lib/prisma";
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
  const conCodigo = libros.length ? await conCodigoDeEntrega(libros) : [];
  const secreto = secretoDeEntrega();
  // Qué lleva cada sobre: igual que lo que ve quien escanea el QR (impresiones, libritos y digitales).
  const deTienda = conCodigo.filter((l) => l.preCompraItemId != null && l.albumOrderId == null && l.pedido != null);
  const canjeDeTienda = await canjeDePreventas(deTienda.map((l) => l.pedido as number));
  const canjesDeLibritos = [...new Set(conCodigo.flatMap((l) => (l.albumOrderId != null && l.preCompraItemId == null ? [l.albumOrderId] : [])))];
  const disenosPorCanje = canjesDeLibritos.length
    ? await prisma.designProject.groupBy({ by: ["albumOrderId"], where: { albumOrderId: { in: canjesDeLibritos } }, _count: { _all: true } })
    : [];
  const libritosDelCanje = new Map(disenosPorCanje.map((d) => [d.albumOrderId, d._count._all]));
  const pedidos: PedidoParaContenido[] = [
    ...conCodigo.map((l) =>
      l.preCompraItemId != null
        ? { canjeId: l.albumOrderId ?? (l.pedido != null ? (canjeDeTienda.get(l.pedido) ?? null) : null), libritos: 1 }
        : { canjeId: l.albumOrderId ?? null, libritos: Math.max(1, libritosDelCanje.get(l.albumOrderId ?? -1) ?? 1) },
    ),
    ...copias.map((c) => ({ canjeId: c.orderId, libritos: 0 })),
  ];
  const textos = await textosDeContenido(pedidos);
  const todos = ordenDeImpresion([
    ...conCodigo.map((l, i) => ({ ...l, contenido: textos[i] ?? "" })),
    ...copias.map((c, i) => ({
      ...c,
      pedido: c.orderId,
      contenido: textos[conCodigo.length + i] ?? "",
      qrToken: secreto ? codigoDeCanje(c.orderId, secreto) : null,
    })),
  ]);
  if (todos.length === 0) return null;
  return etiquetas(todos);
}
