/**
 * QR del sobre de un pedido común: lo que quedó de las reglas viejas. Quién puede hacer qué lo
 * decide `lib/entrega-qr/reglas.ts`; acá sólo viven los nombres de los estados, el código de la
 * URL y las fotos agrupadas que muestra el sobre.
 */

/** Cómo se llama cada estado del pedido espejo: uno solo para el sobre, el panel y la ficha del pedido. */
export const ESTADOS_DEL_PEDIDO: Readonly<Record<string, string>> = {
  CREATED: "En preparación",
  IN_PRODUCTION: "En el laboratorio",
  READY: "Listo en el laboratorio",
  READY_TO_PICKUP: "Listo para retirar",
  SHIPPED: "En camino",
  DELIVERED: "Entregado",
  RETIRED: "Entregado",
  CANCELED: "Cancelado",
};
export function textoDelEstadoDelPedido(status: string): string {
  return ESTADOS_DEL_PEDIDO[status] ?? "En preparación";
}

/**
 * El código como llega en la URL. Next ya decodifica los parámetros; por si llega todavía
 * codificado se decodifica una vez, y un «%» suelto da null (código inválido) en vez de un error.
 */
export function codigoDeLaRuta(crudo: unknown): string | null {
  let t = String(crudo ?? "");
  try {
    t = decodeURIComponent(t);
  } catch {
    return null;
  }
  t = t.trim();
  return t ? t : null;
}

export const CODIGO_INVALIDO = "Este código no es válido.";
export const NO_PODES = "No podés hacer eso con este pedido.";

/** Una entrada por foto, en el orden del pedido, con sus tipos («13x18 ×2», «Impresa»). */
export function agruparFotos(
  items: ReadonlyArray<{ photoId: number | null; size: string | null; quantity: number }>,
): Array<{ photoId: number; tipos: string[] }> {
  const porFoto = new Map<number, string[]>();
  for (const it of items) {
    if (it.photoId == null) continue;
    const base = it.size?.trim() || "Impresa";
    const tipo = it.quantity > 1 ? `${base} ×${it.quantity}` : base;
    const lista = porFoto.get(it.photoId) ?? [];
    lista.push(tipo);
    porFoto.set(it.photoId, lista);
  }
  return [...porFoto.entries()].map(([photoId, tipos]) => ({ photoId, tipos }));
}
