/** Lo que quedó entre corchetes es un dato que falta: así no se envía. Módulo PURO. */
export function tieneHuecos(texto: string): boolean {
  return /\[[^\]]+\]/.test(texto);
}
