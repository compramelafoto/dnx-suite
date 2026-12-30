/**
 * El acabado (mate, brillo…) de una copia sale de lo que vende el fotógrafo, no del navegador.
 *
 * La pantalla de compra arranca en «Brillo»: si el producto no llegó a asignarse, el pedido
 * quedaba en brillo aunque el álbum sólo vendiera mate, y el laboratorio recibía el dato mal.
 */

export type ProductoConAcabado = {
  id: number;
  name: string;
  size: string | null;
  acabado: string | null;
};

type CopiaPedida = {
  productId?: unknown;
  productName?: unknown;
  size?: unknown;
  finish?: unknown;
};

const limpio = (v: unknown): string => (v == null ? "" : String(v).trim());
const medida = (v: unknown): string => limpio(v).toLowerCase().replace(/cm$/, "").replace(/\s+/g, "");
const nombre = (v: unknown): string => (limpio(v).split(" - ")[0] ?? "").trim().toLowerCase();
const acabado = (v: unknown): string => limpio(v).toUpperCase();

/**
 * Acabado que corresponde a la copia, en mayúsculas. `productos` son los que ofrece el álbum.
 * - Con producto elegido: el de ese producto.
 * - Sin producto: el pedido si se vende en esa medida; si no, el primero que se vende.
 * - Si no hay con qué comparar (sin productos, otra medida, producto de un laboratorio), queda
 *   el pedido tal cual.
 */
export function acabadoQueSeVende(copia: CopiaPedida, productos: readonly ProductoConAcabado[]): string | null {
  const pedido = acabado(copia.finish) || null;
  const id = Number(copia.productId);
  if (Number.isInteger(id) && id > 0) {
    const elegido = productos.find((p) => p.id === id);
    return elegido ? acabado(elegido.acabado) || pedido : pedido;
  }
  const deLaMedida = productos.filter((p) => p.size && medida(p.size) === medida(copia.size));
  const delNombre = nombre(copia.productName)
    ? deLaMedida.filter((p) => nombre(p.name) === nombre(copia.productName))
    : [];
  const ofrecidos = (delNombre.length > 0 ? delNombre : deLaMedida).map((p) => acabado(p.acabado));
  // Un producto sin acabado cargado no obliga a nada: vale lo que se pidió.
  if (ofrecidos.length === 0 || ofrecidos.includes("")) return pedido;
  return pedido && ofrecidos.includes(pedido) ? pedido : ofrecidos[0]!;
}
