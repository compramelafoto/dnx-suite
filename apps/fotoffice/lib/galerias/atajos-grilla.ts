/**
 * Atajos de teclado de la grilla del cliente: qué foto queda a la derecha, a la izquierda, arriba o abajo de la
 * marcada. Es aritmética sobre los rectángulos que ocupan las fotos en pantalla, así sirve igual para la grilla
 * cuadrada, la justificada (filas de distinto largo) y el relato.
 */

export type Rect = { top: number; left: number; width: number; height: number };
/** Margen en px para la separación entre fotos y los redondeos de la pantalla. */
const TOLERANCIA = 2;

export type Flecha = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

export function esFlecha(tecla: string): tecla is Flecha {
  return tecla === "ArrowLeft" || tecla === "ArrowRight" || tecla === "ArrowUp" || tecla === "ArrowDown";
}

/**
 * La posición de la foto a la que se pasa desde `actual` con la flecha `tecla`, o `null` si no hay (borde).
 * - ← y → siguen el orden de la galería: de la última de una fila se pasa a la primera de la siguiente.
 * - ↑ y ↓ van a la fila de arriba o de abajo, a la foto cuyo centro queda más cerca en horizontal.
 *   Una foto es de otra fila si no se superpone en vertical con la actual.
 */
export function vecinoEnGrilla(rects: readonly Rect[], actual: number, tecla: Flecha): number | null {
  if (actual < 0 || actual >= rects.length) return null;
  if (tecla === "ArrowRight") return actual + 1 < rects.length ? actual + 1 : null;
  if (tecla === "ArrowLeft") return actual > 0 ? actual - 1 : null;

  const yo = rects[actual];
  const medioX = yo.left + yo.width / 2;
  const abajo = tecla === "ArrowDown";
  // Otra fila es la que empieza donde termina la actual (o más allá): así, en el trío del relato, la foto grande
  // del costado no cuenta como «abajo» de la chica de arriba, aunque su centro quede más bajo.
  const delLado = rects
    .map((r, i) => ({ i, r }))
    .filter(({ r }) => (abajo ? r.top >= yo.top + yo.height - TOLERANCIA : r.top + r.height <= yo.top + TOLERANCIA));
  if (delLado.length === 0) return null;
  // La fila más próxima: las que arrancan (o terminan, hacia arriba) a menos de media foto de la más cercana.
  const cercana = delLado.reduce((a, b) => (abajo ? (b.r.top < a.r.top ? b : a) : b.r.top + b.r.height > a.r.top + a.r.height ? b : a));
  const fila = delLado.filter(({ r }) =>
    abajo ? r.top < cercana.r.top + cercana.r.height / 2 : r.top + r.height > cercana.r.top + cercana.r.height / 2,
  );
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
