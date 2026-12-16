/**
 * Un solo link por álbum: `/album/[slug]`. Lo que muestra cambia solo:
 * - con packs vigentes (preventa o lista), la página de los packs, haya o no fotos subidas;
 * - sin packs, la galería de siempre (y, con fotos ocultas, «¿Qué querés llevar?» con los
 *   productos sueltos).
 *
 * Mientras haya packs vigentes la puerta de entrada son los packs. Los links que abren la galería
 * para otra cosa (el canje del pack, la vista del fotógrafo, una carpeta) no pasan por los packs,
 * el fotógrafo y el admin ven la galería, y con las fotos ya subidas la familia puede tocar
 * «Quiero ver las fotos primero» (`?ver=fotos`) para mirarlas antes de elegir su pack.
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
  const ver = input.searchParams.ver;
  if ((Array.isArray(ver) ? ver[0] : ver) === "fotos") return false;
  return !PARAMS_QUE_ABREN_LA_GALERIA.some((k) => input.searchParams[k] != null);
}
