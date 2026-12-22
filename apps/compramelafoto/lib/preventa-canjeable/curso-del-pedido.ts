/**
 * Curso de un pedido escolar de la tienda (PreCompraOrder).
 *
 * Si el curso se eligió de la lista de la escuela, vale ese. Si la escuela no
 * tenía cursos cargados, el padre lo escribió a mano y quedó sólo como texto
 * en `studentCourseSnapshot` (con `schoolCourseId` en null).
 */
export type CursoDelPedido = { name: string; division: string | null };

export function cursoDelPedido(pedido: {
  schoolCourse?: { name: string; division: string | null } | null;
  studentCourseSnapshot?: string | null;
  studentDivisionSnapshot?: string | null;
}): CursoDelPedido | null {
  if (pedido.schoolCourse) {
    return { name: pedido.schoolCourse.name, division: pedido.schoolCourse.division };
  }
  const nombre = pedido.studentCourseSnapshot?.trim();
  if (!nombre) return null;
  return { name: nombre, division: pedido.studentDivisionSnapshot?.trim() || null };
}

/** «7mo A», o null si el pedido no tiene curso. */
export function textoCursoDelPedido(pedido: Parameters<typeof cursoDelPedido>[0]): string | null {
  const curso = cursoDelPedido(pedido);
  if (!curso) return null;
  return [curso.name, curso.division].filter(Boolean).join(" ").trim() || null;
}

/** Normaliza lo que escribió el padre: sin espacios de más y con un tope de largo. */
export function normalizarCursoEscrito(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const limpio = valor.replace(/\s+/g, " ").trim().slice(0, 60);
  return limpio || null;
}

/**
 * Curso de una compra escolar sin padrón (modo clásico).
 * Con cursos cargados en la escuela, hay que elegir uno de la lista.
 * Sin cursos cargados, vale el curso escrito a mano (queda como texto).
 */
export function resolverCursoEscolar(entrada: {
  cursosDeLaEscuela: Array<{ id: number }>;
  schoolCourseId: number | null;
  cursoEscrito: string | null;
}): { ok: true; schoolCourseId: number | null; cursoTexto: string | null } | { ok: false; error: string } {
  if (entrada.cursosDeLaEscuela.length === 0) {
    if (!entrada.cursoEscrito) return { ok: false, error: "Escribí el curso/división del alumno" };
    return { ok: true, schoolCourseId: null, cursoTexto: entrada.cursoEscrito };
  }
  const id = entrada.schoolCourseId;
  if (!id || !Number.isFinite(id)) return { ok: false, error: "Seleccioná el curso/división del alumno" };
  if (!entrada.cursosDeLaEscuela.some((c) => c.id === id)) {
    return { ok: false, error: "Curso no válido para esta escuela" };
  }
  return { ok: true, schoolCourseId: id, cursoTexto: null };
}
