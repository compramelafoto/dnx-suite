/**
 * Atajos de teclado de la grilla del cliente: qué foto queda a la derecha, a la izquierda, arriba o abajo de la
 * marcada. Es aritmética sobre los rectángulos que ocupan las fotos en pantalla, así sirve igual para la grilla
 * cuadrada, la justificada (filas de distinto largo) y el relato.
 */

export type Rect = { top: number; left: number; width: number; height: number };
export type Flecha = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

export function esFlecha(tecla: string): tecla is Flecha {
  return tecla === "ArrowLeft" || tecla === "ArrowRight" || tecla === "ArrowUp" || tecla === "ArrowDown";
}

/**
 * La posición de la foto a la que se pasa desde `actual` con la flecha `tecla`, o `null` si no hay (borde).
 * - ← y → siguen el orden de la galería: de la última de una fila se pasa a la primera de la siguiente.
 * - ↑ y ↓ van a la fila de arriba o de abajo, a la foto cuyo centro queda más cerca en horizontal.
 *   Una foto es de otra fila si su centro queda por encima o por debajo de la actual.
 */
export function vecinoEnGrilla(rects: readonly Rect[], actual: number, tecla: Flecha): number | null {
  if (actual < 0 || actual >= rects.length) return null;
  if (tecla === "ArrowRight") return actual + 1 < rects.length ? actual + 1 : null;
  if (tecla === "ArrowLeft") return actual > 0 ? actual - 1 : null;

  const yo = rects[actual];
  const medioY = yo.top + yo.height / 2;
  const medioX = yo.left + yo.width / 2;
  const abajo = tecla === "ArrowDown";
  // Candidatas: las que tienen el centro del lado pedido, a más de media foto de distancia.
  const delLado = rects
    .map((r, i) => ({ i, r, centro: r.top + r.height / 2 }))
    .filter(({ centro }) => (abajo ? centro > medioY + yo.height / 2 : centro < medioY - yo.height / 2));
  if (delLado.length === 0) return null;
  // La fila más próxima: las candidatas cuyo centro está a menos de media foto del centro más cercano.
  const cercano = abajo ? Math.min(...delLado.map((c) => c.centro)) : Math.max(...delLado.map((c) => c.centro));
  const fila = delLado.filter((c) => Math.abs(c.centro - cercano) < c.r.height / 2);
  let mejor = fila[0];
  for (const c of fila) {
    const d = Math.abs(c.r.left + c.r.width / 2 - medioX);
    if (d < Math.abs(mejor.r.left + mejor.r.width / 2 - medioX)) mejor = c;
  }
  return mejor.i;
}

/** La primera foto que se ve, aunque sea en parte, en una pantalla de `alto` px (descontando la barra fija). */
export function primeraVisible(rects: readonly Rect[], alto: number): number | null {
  const i = rects.findIndex((r) => r.top + r.height > 0 && r.top < alto);
  return i === -1 ? (rects.length > 0 ? 0 : null) : i;
}
