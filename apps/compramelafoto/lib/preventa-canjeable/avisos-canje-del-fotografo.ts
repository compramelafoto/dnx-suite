/**
 * Avisos de un canje que eligió el fotógrafo por la familia («Yo (el fotógrafo)», «Elegir de
 * corrido», «Misma foto para todos»):
 *
 * - Al fotógrafo, nunca: él mismo hizo el pedido.
 * - A la familia, sólo si el canje trae fotos digitales: el comprobante y el WhatsApp llevan el
 *   link de descarga. Si son sólo impresas, no se le avisa (se las entregan en mano).
 *
 * Puro, para poder probarlo. Lo usan el cierre del canje (`completePreventaRedemption` →
 * `runAlbumOrderPaidSideEffects`) y la tarea que reenvía comprobantes faltantes.
 */
export function familiaRecibeAvisoDelCanje(items: ReadonlyArray<{ productType: string }>): boolean {
  return items.some((i) => i.productType === "DIGITAL");
}
