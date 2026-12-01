/**
 * Tema de la galería del cliente: claro (fondo blanco) u oscuro (fondo casi negro).
 * Las clases y variables (`--gal-*`, `.fo-gal-btn`, `.fo-gal-cap`, `.fo-gal-titulo`) están en
 * `app/globals.css`, bloque «Galería del cliente».
 */
export type TemaGaleria = "claro" | "oscuro";

export function clasesTema(tema: TemaGaleria): string {
  return tema === "oscuro" ? "fo-gal fo-gal-oscuro" : "fo-gal fo-gal-claro";
}
