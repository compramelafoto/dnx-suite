/**
 * El código del TP como viene en el enlace: se pasa a mayúsculas y se le sacan espacios y guiones.
 * Cualquier otra cosa (barras, signos, más de 16 caracteres) no es un código: `null`.
 * La validación de verdad la hace el servidor contra la base.
 */
export function limpiarCodigoTp(crudo: unknown): string | null {
  if (typeof crudo !== "string") return null;
  const limpio = crudo.toUpperCase().replace(/[\s-]/g, "");
  return /^[A-Z0-9]{1,16}$/.test(limpio) ? limpio : null;
}

export const rutaDelTp = (codigo: string) => `/estudiantes/tp/${codigo}`;
