/**
 * Un solo link por álbum: `/album/[slug]`. Lo que muestra cambia solo:
 * - con packs vigentes (preventa o lista), la página de los packs, haya o no fotos subidas;
 * - sin packs, la galería de siempre (y, con fotos ocultas, «¿Qué querés llevar?» con los
 *   productos sueltos).
 *
 * Mientras haya packs vigentes no se ofrecen productos sueltos: lo que la familia compra son
 * los packs (las copias extra ya están entre ellos). Sólo los links que abren la galería para
 * otra cosa (el canje del pack, la vista del fotógrafo, una carpeta) no pasan por los packs, y
 * el fotógrafo y el admin ven la galería.
 */
const PARAMS_QUE_ABREN_LA_GALERIA = ["preventaPackToken", "canje", "vista", "folderId", "folder"];

export function debeMostrarLosPacks(input: {
  hasPhotos: boolean;
  hayPacksVigentes: boolean;
  esDelFotografo: boolean;
  searchParams: Record<string, string | string[] | undefined>;
}): boolean {
  if (!input.hayPacksVigentes) return false;
  if (!input.hasPhotos) return true;
  if (input.esDelFotografo) return false;
  // `?ver=fotos`: el botón «Ver las fotos primero» de la página de packs. Quien todavía no compró
  // mira el álbum antes de elegir el pack. (`?ver=productos` sigue en los packs.)
  if (input.searchParams.ver === "fotos") return false;
  return !PARAMS_QUE_ABREN_LA_GALERIA.some((k) => input.searchParams[k] != null);
}
