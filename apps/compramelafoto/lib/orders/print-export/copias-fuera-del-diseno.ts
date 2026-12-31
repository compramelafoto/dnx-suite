/**
 * Qué ítems de impresión de un pedido van sueltos cuando el pedido tiene diseños (librito,
 * carpeta escolar).
 *
 * Cada foto del diseño se lleva una unidad: la que se imprime dentro del PDF. Si la familia
 * además pidió una copia de esa misma foto (una 15x21 de la foto de tapa), esa copia sigue
 * yendo suelta. Antes se descartaba todo ítem con una foto del diseño y la copia se perdía.
 *
 * Se descuenta primero de los ítems del producto con plantilla («Librito», «20x30 cm abierto», sin
 * medida). Si la foto tiene un ítem así, el diseño nunca se lleva además una copia: el diseño puede
 * anotar la foto dos veces (una por el librito y otra por la copia) y la copia se perdía.
 */

type ItemDeImpresion = { photoId: number; quantity: number; size?: string | null };

/**
 * «15x21 cm», «10 x 15»: un tamaño de copia. «Librito», «20x30 cm abierto» (la medida del librito
 * desplegado) o vacío: parte de un diseño.
 */
export function esTamanoDeCopia(size: string | null | undefined): boolean {
  const s = size ?? "";
  return /\d\s*x\s*\d/i.test(s) && !/abiert[oa]/i.test(s);
}

export function copiasFueraDelDiseno<T extends ItemDeImpresion>(
  items: readonly T[],
  fotosDeLosDisenos: readonly number[],
): T[] {
  const pendientes = new Map<number, number>();
  for (const id of fotosDeLosDisenos) pendientes.set(id, (pendientes.get(id) ?? 0) + 1);

  const restante = new Map<T, number>(items.map((it) => [it, Number(it.quantity || 0)]));
  const conItemDeDiseno = new Set(items.filter((it) => !esTamanoDeCopia(it.size)).map((it) => it.photoId));
  const orden = [...items].sort((a, b) => Number(esTamanoDeCopia(a.size)) - Number(esTamanoDeCopia(b.size)));
  for (const it of orden) {
    const falta = pendientes.get(it.photoId) ?? 0;
    if (falta === 0) continue;
    if (esTamanoDeCopia(it.size) && conItemDeDiseno.has(it.photoId)) continue;
    const usadas = Math.min(falta, restante.get(it) ?? 0);
    restante.set(it, (restante.get(it) ?? 0) - usadas);
    pendientes.set(it.photoId, falta - usadas);
  }

  return items.flatMap((it) => {
    const quedan = restante.get(it) ?? 0;
    if (quedan <= 0) return [];
    return [quedan === Number(it.quantity || 0) ? it : { ...it, quantity: quedan }];
  });
}
