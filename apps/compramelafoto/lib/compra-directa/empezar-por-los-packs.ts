/**
 * Un solo link por álbum: `/album/[slug]`. Lo que muestra cambia solo:
 * - con packs vigentes (preventa o lista), la página de los packs, haya o no fotos subidas;
 * - sin packs, la galería de siempre (y, con fotos ocultas, «¿Qué querés llevar?» con los
 *   productos sueltos).
 *
 * Con fotos subidas, desde los packs se sigue a los productos sueltos con `?ver=productos`, y
 * los links que abren la galería para otra cosa (ver las fotos, el canje del pack, la vista del
 * fotógrafo, una carpeta) no pasan por los packs. El fotógrafo y el admin ven la galería.
 */
export const VER_PRODUCTOS = "productos";

const PARAMS_QUE_ABREN_LA_GALERIA = ["ver", "preventaPackToken", "canje", "vista", "folderId", "folder"];

export function debeMostrarLosPacks(input: {
  hasPhotos: boolean;
  hayPacksVigentes: boolean;
  esDelFotografo: boolean;
  searchParams: Record<string, string | string[] | undefined>;
}): boolean {
  if (!input.hayPacksVigentes) return false;
  if (!input.hasPhotos) return true;
  if (input.esDelFotografo) return false;
  return !PARAMS_QUE_ABREN_LA_GALERIA.some((k) => input.searchParams[k] != null);
}

/** Link a los productos sueltos de la galería, salteando los packs. */
export function linkProductosSueltos(galeriaHref: string): string {
  return `${galeriaHref}${galeriaHref.includes("?") ? "&" : "?"}ver=${VER_PRODUCTOS}`;
}
