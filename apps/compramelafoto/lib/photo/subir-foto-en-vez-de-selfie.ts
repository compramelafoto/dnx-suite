/** Donde se puede subir una foto guardada, esa foto o la selfie puede buscar a varias personas a la vez (02/01/2027). */
export const MAX_PERSONAS_POR_FOTO = 4;

/**
 * Álbumes con fotos ocultas donde, además de sacarse la selfie, se puede subir una foto guardada
 * en el celular (30/12/2026: Playa, de la agencia Fotoshow). En los demás sólo se abre la cámara:
 * así es más difícil buscar a otra persona con una foto ajena, sobre todo en álbumes escolares.
 * Se suman otros con SUBIR_FOTO_SELFIE_ALBUM_IDS (ids separados por coma).
 */
export const SUBIR_FOTO_ALBUM_IDS_DEFAULT: readonly number[] = [1806];

export function albumPermiteSubirFoto(albumId: number, env: NodeJS.ProcessEnv = process.env): boolean {
  if (SUBIR_FOTO_ALBUM_IDS_DEFAULT.includes(albumId)) return true;
  return (env.SUBIR_FOTO_SELFIE_ALBUM_IDS ?? "").split(",").some((p) => p.trim() !== "" && Number(p) === albumId);
}
