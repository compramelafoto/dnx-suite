/**
 * Clases de los campos de formulario del módulo docente («Cuaderno cálido»), en lugar de fo-input y
 * fo-label. En el celular miden 40 px de alto para tocarlos con el dedo; desde sm vuelven a compactos.
 */
const campoDeAncho = (ancho: string) =>
  `min-h-10 ${ancho} rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde-campo)] bg-[var(--doc-superficie)] px-2.5 py-1.5 text-[13px] text-[var(--doc-texto)] focus:border-[var(--doc-primario)] focus:outline-none focus:ring-2 focus:ring-[var(--doc-primario-suave)] sm:min-h-0`;

export const CAMPO = campoDeAncho("w-full");

/** Campo angosto (un número corto): ancho fijo, no ocupa toda la fila. */
export const CAMPO_CORTO = campoDeAncho("w-32");

/** Texto que va arriba de cada campo. */
export const ETIQUETA_CAMPO = "mb-1 block text-xs font-semibold text-[var(--doc-texto-2)]";

/** Texto de ayuda chico debajo de un formulario. */
export const AYUDA_CAMPO = "text-xs text-[var(--doc-texto-2)]";

/** Casilla de verificación con la fila entera tocable (40 px en el celular). Sin color: lo pone quien la usa. */
export const FILA_CASILLA = "flex min-h-10 items-center gap-2 text-[13px] sm:min-h-0";
export const CASILLA = "size-4 shrink-0 accent-[var(--doc-primario)]";
