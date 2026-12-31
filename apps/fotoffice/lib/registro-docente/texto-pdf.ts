/**
 * Regla común de lo que Helvetica (StandardFonts, codificación WinAnsi) puede dibujar. Archivo liviano:
 * sin sharp ni pdf-lib, para que lo use cualquier módulo puro.
 */

/** Caracteres de WinAnsi fuera de Latin-1 que Helvetica sí dibuja. */
export const EXTRA_WINANSI = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ".split(""));

/** true si Helvetica dibuja el carácter (el salto de línea cuenta como dibujable). */
export function esWinAnsi(ch: string): boolean {
  const c = ch.codePointAt(0) ?? 0;
  return ch === "\n" || (c >= 0x20 && c <= 0x7e) || (c >= 0xa1 && c <= 0xff) || EXTRA_WINANSI.has(ch);
}
