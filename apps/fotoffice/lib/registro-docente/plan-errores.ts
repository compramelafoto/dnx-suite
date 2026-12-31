/**
 * Traduce lo que tiran las funciones de `plan-servidor` y `biblioteca-servidor` a un mensaje para la
 * pantalla. Los códigos internos (NO_EXISTE, ULTIMA_UNIDAD, CONSIGNAS_EN_OTRA_UNIDAD, ARCHIVADO, NO_PERMITIDO) tienen su texto; sólo pasan tal cual los mensajes que el
 * servidor ya escribe para el docente. Cualquier otro error (base, almacenamiento) queda en un
 * aviso genérico: nunca se muestra un código ni un mensaje técnico.
 */

const POR_CODIGO: Record<string, string> = {
  NO_EXISTE: "Eso ya no existe o no es de tu cuenta. Actualizá la página.",
  ULTIMA_UNIDAD: "La planificación tiene que tener al menos una unidad: no se puede borrar la última.",
  CONSIGNAS_EN_OTRA_UNIDAD:
    "No se puede borrar la unidad: hay consignas suyas en documentos de otras unidades. Sacalas de esos documentos primero.",
  ARCHIVADO: "El curso está archivado: su avance ya no se puede cambiar.",
  NO_PERMITIDO: "No tenés permiso para retirar esa versión: sólo la puede retirar quien la publicó.",
};

/** Mensajes de `plan-servidor` y `biblioteca-servidor` que ya están pensados para el docente. */
const PARA_EL_DOCENTE = [
  "Falta el título.",
  "El nivel no es válido.",
  "No se pudieron copiar los archivos del material. Probá de nuevo.",
  "Falta el nombre de autor.",
  "La visibilidad no es válida.",
  "No se pudieron copiar los archivos para publicar. Probá de nuevo.",
  "No se pudo publicar. Probá de nuevo.",
  "No se pudieron copiar los archivos. Probá de nuevo.",
];

const GENERICO = "No se pudo guardar. Probá de nuevo en un momento.";

export function mensajeDeErrorPlan(err: unknown): string {
  const mensaje = err instanceof Error ? err.message : "";
  if (POR_CODIGO[mensaje]) return POR_CODIGO[mensaje];
  if (PARA_EL_DOCENTE.includes(mensaje) || mensaje.startsWith("El TP modelo no es válido")) return mensaje;
  return GENERICO;
}
