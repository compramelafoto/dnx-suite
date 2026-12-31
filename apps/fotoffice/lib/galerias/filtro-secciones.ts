/**
 * Secciones de la galería del cliente (módulo PURO, lo usan componentes de cliente): filtrar por la
 * pestaña elegida, qué pestañas mostrar y cómo se arma la vista «Relato».
 */

type ConSeccion = { id: string; seccionId: string | null };
export type SeccionDeRelato = { id: string; nombre: string; texto: string | null };

export type BloqueDeRelato =
  | { tipo: "trio"; ids: [string, string, string] }
  | { tipo: "ancha"; id: string }
  | { tipo: "resto"; ids: string[] };

/** Las fotos de una sección, en el orden original; con null, todas. */
export function fotosDeSeccion<T extends ConSeccion>(fotos: readonly T[], seccionId: string | null): T[] {
  return seccionId === null ? [...fotos] : fotos.filter((f) => f.seccionId === seccionId);
}

/** Sólo las secciones que tienen alguna foto (las demás no se muestran como pestaña). */
export function seccionesConFotos<S extends { id: string }>(secciones: readonly S[], fotos: readonly ConSeccion[]): S[] {
  const usadas = new Set(fotos.map((f) => f.seccionId));
  return secciones.filter((s) => usadas.has(s.id));
}

/**
 * Bloques del relato: una grande (2/3) con dos apiladas (1/3), después una a todo el ancho, y así.
 * Si al empezar un trío quedan menos de tres, van juntas en un «resto».
 */
export function bloquesDeRelato(ids: readonly string[]): BloqueDeRelato[] {
  const bloques: BloqueDeRelato[] = [];
  let i = 0;
  while (i < ids.length) {
    if (ids.length - i < 3) {
      bloques.push({ tipo: "resto", ids: ids.slice(i) });
      break;
    }
    bloques.push({ tipo: "trio", ids: [ids[i]!, ids[i + 1]!, ids[i + 2]!] });
    i += 3;
    if (i < ids.length) bloques.push({ tipo: "ancha", id: ids[i++]! });
  }
  return bloques;
}

/**
 * Las fotos agrupadas por sección, en el orden de las secciones. Las sueltas (o de una sección que ya
 * no está) van al final, en un grupo sin título. Los grupos vacíos no aparecen.
 */
export function gruposDeRelato<T extends ConSeccion>(
  fotos: readonly T[],
  secciones: readonly SeccionDeRelato[],
): { seccion: SeccionDeRelato | null; fotos: T[] }[] {
  const conocidas = new Set(secciones.map((s) => s.id));
  const grupos = secciones.map((s) => ({ seccion: s as SeccionDeRelato | null, fotos: fotos.filter((f) => f.seccionId === s.id) }));
  grupos.push({ seccion: null, fotos: fotos.filter((f) => f.seccionId === null || !conocidas.has(f.seccionId)) });
  return grupos.filter((g) => g.fotos.length > 0);
}
