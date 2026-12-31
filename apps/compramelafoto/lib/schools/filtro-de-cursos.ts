/**
 * Filtro por curso de «Pedidos escolares»: se pueden elegir varios cursos a la vez, para juntar en un
 * mismo lote los que entran juntos. Lista vacía = todos los cursos.
 */

/** Lee lo guardado en el navegador. Antes se guardaba un solo curso como texto: sigue valiendo. */
export function comoListaDeCursos(v: unknown): string[] | null {
  if (typeof v === "string") return v ? [v] : [];
  if (!Array.isArray(v)) return null;
  return [...new Set(v.filter((c): c is string => typeof c === "string" && c !== ""))];
}

/** Agrega el curso si no estaba elegido; si estaba, lo saca. */
export function alternarCurso(elegidos: readonly string[], curso: string): string[] {
  return elegidos.includes(curso) ? elegidos.filter((c) => c !== curso) : [...elegidos, curso];
}

/** Si un pedido de ese curso se ve con el filtro. Los pedidos sin curso sólo se ven con «Todos». */
export function pasaElFiltroDeCursos(elegidos: readonly string[], curso: string | null): boolean {
  return elegidos.length === 0 || (curso != null && elegidos.includes(curso));
}

export function ordenarCursos(cursos: Iterable<string>): string[] {
  return [...new Set(cursos)].sort((a, b) => a.localeCompare(b, "es", { numeric: true }));
}

/** «2° Grado A, 2° Grado B»; con más de `maximo`, «2° Grado A, 2° Grado B y 3 más». Vacío si son todos. */
export function nombrarCursos(elegidos: readonly string[], maximo = 4): string {
  const cursos = ordenarCursos(elegidos);
  if (cursos.length <= maximo) return cursos.join(", ");
  return `${cursos.slice(0, maximo).join(", ")} y ${cursos.length - maximo} más`;
}
