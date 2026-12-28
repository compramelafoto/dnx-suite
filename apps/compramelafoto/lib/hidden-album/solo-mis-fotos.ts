/**
 * En un álbum con fotos ocultas la selfie habilita dos grupos: las fotos donde se reconoció a la
 * persona y las que no tienen ningún rostro (detalles, salón, objetos). El segundo grupo puede ser
 * mucho más grande que el primero; con «SOLO las fotos donde aparezco yo» la familia lo saca.
 */
export type SoloMisFotos = {
  /** El botón se ofrece sólo si cambia algo: hay fotos suyas y también hay otras. */
  disponible: boolean;
  /** Fotos donde aparece, dentro de las que está viendo. */
  propias: number;
  total: number;
};

/** `reconocidas`: `null` si no corresponde (álbum abierto, fotógrafo, sin selfie). */
export function resumenSoloMisFotos(visibles: readonly number[], reconocidas: readonly number[] | null): SoloMisFotos {
  const total = visibles.length;
  if (!reconocidas) return { disponible: false, propias: 0, total };
  const set = new Set(reconocidas);
  const propias = visibles.filter((id) => set.has(id)).length;
  return { disponible: propias > 0 && propias < total, propias, total };
}
