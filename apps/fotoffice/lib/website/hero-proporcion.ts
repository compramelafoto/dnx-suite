/**
 * La proporción del banner cuando su alto es «según la foto».
 *
 * Con el alto fijo (`compact`, `normal`, `large`) el banner es una franja cada vez más apaisada
 * a medida que crece la pantalla, y una foto de 3:2 llega a perder casi la mitad de su alto.
 * Para un sitio de fotógrafos eso es el defecto más caro que puede tener un banner.
 */

/** Un banner más apaisado que esto deja de leerse como banner y pasa a ser una línea. */
const MAS_APAISADO = 3;
/** Y más alto que esto se come la pantalla entera antes de que se vea nada más. */
const MAS_ALTO = 0.75;

/**
 * Elige una sola proporción (ancho ÷ alto) para todas las placas del banner.
 *
 * Se queda con la **más angosta**: si tomara la más apaisada, la foto más alta del carrusel
 * quedaría cortada arriba y abajo, que es justamente lo que este alto viene a evitar. Las fotos
 * más apaisadas, en cambio, sobran de ancho y el recorte lateral casi no se nota.
 *
 * Devuelve `null` mientras no haya ninguna medida utilizable: quien llama debe seguir con el
 * alto de siempre en vez de dejar el banner sin altura.
 */
export function proporcionDelBanner(proporciones: readonly number[]): number | null {
  const validas = proporciones.filter((p) => Number.isFinite(p) && p > 0);
  if (validas.length === 0) return null;
  const angosta = Math.min(...validas);
  return Math.min(MAS_APAISADO, Math.max(MAS_ALTO, angosta));
}
