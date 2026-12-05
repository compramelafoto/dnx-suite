/**
 * Partes del ZIP de un lote de impresión. Un ZIP lleva hasta 15 pedidos (el mismo tope que
 * `export-print-lote`: la función dura lo que tarda la descarga, máximo cinco minutos); un lote
 * más grande se baja en partes, cada una con su enlace.
 *
 * Sin base de datos, para poder probarlo. Lo usa `zip-del-lote`.
 */

export const PEDIDOS_POR_PARTE = 15;

/** Los pedidos de a 15, en el orden en que vienen. Sin pedidos no hay partes. */
export function partesDelLote(albumOrderIds: number[]): number[][] {
  const partes: number[][] = [];
  for (let i = 0; i < albumOrderIds.length; i += PEDIDOS_POR_PARTE) {
    partes.push(albumOrderIds.slice(i, i + PEDIDOS_POR_PARTE));
  }
  return partes;
}

/** «Lote 4 - parte 2 de 3.zip». `parte` empieza en 1. */
export function nombreDeLaParte(nombreDelLote: string, parte: number, totalDePartes: number): string {
  return `${nombreDelLote} - parte ${parte} de ${totalDePartes}.zip`;
}

/** Los PDF de control que van en la carpeta `Control/` del ZIP de un lote común. */
export const PDF_DE_CONTROL = {
  remito: "REMITO.pdf",
  sobres: "SOBRES.pdf",
  etiqueta: "ETIQUETA DEL LOTE.pdf",
} as const;

export type PdfDeControl = keyof typeof PDF_DE_CONTROL;

/**
 * Qué PDF de control lleva la parte `parte` (empieza en 1). El remito y los sobres van en cada parte,
 * con los pedidos de esa parte. La etiqueta es una sola para todo el lote (va en la bolsa), así que
 * va sólo en la primera parte, para que no se imprima repetida.
 */
export function pdfsDeLaParte(parte: number): PdfDeControl[] {
  return parte === 1 ? ["remito", "sobres", "etiqueta"] : ["remito", "sobres"];
}

/**
 * Si un pedido del lote entró en el ZIP de una parte: su pedido de álbum está entre los códigos de
 * los planes de la parte. Sin parte (todo el lote) entran todos.
 */
export function entroEnLaParte(albumOrderId: number | null, codigosDeLaParte: ReadonlySet<string | undefined> | null): boolean {
  if (!codigosDeLaParte) return true;
  return albumOrderId != null && codigosDeLaParte.has(String(albumOrderId));
}
