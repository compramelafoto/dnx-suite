/**
 * Traduce lo que tiran las funciones de `plan-servidor` a un mensaje para la pantalla. Los códigos
 * internos (NO_EXISTE, ULTIMA_UNIDAD, ARCHIVADO) tienen su texto; sólo pasan tal cual los mensajes que el
 * servidor ya escribe para el docente. Cualquier otro error (base, almacenamiento) queda en un
 * aviso genérico: nunca se muestra un código ni un mensaje técnico.
 */

const POR_CODIGO: Record<string, string> = {
  NO_EXISTE: "Eso ya no existe o no es de tu cuenta. Actualizá la página.",
  ULTIMA_UNIDAD: "La planificación tiene que tener al menos una unidad: no se puede borrar la última.",
  ARCHIVADO: "El curso está archivado: su avance ya no se puede cambiar.",
};

/** Mensajes de `plan-servidor` que ya están pensados para el docente. */
const PARA_EL_DOCENTE = [
  "Falta el título.",
  "El nivel no es válido.",
  "No se pudieron copiar los archivos del material. Probá de nuevo.",
];

const GENERICO = "No se pudo guardar. Probá de nuevo en un momento.";

export function mensajeDeErrorPlan(err: unknown): string {
  const mensaje = err instanceof Error ? err.message : "";
  if (POR_CODIGO[mensaje]) return POR_CODIGO[mensaje];
  if (PARA_EL_DOCENTE.includes(mensaje) || mensaje.startsWith("El TP modelo no es válido")) return mensaje;
  return GENERICO;
}
