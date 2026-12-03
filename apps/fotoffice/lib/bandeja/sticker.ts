/**
 * ¿Es un sticker? Módulo PURO. WhatsApp los manda como imagen y se guardan con el tipo IMAGEN
 * (así se ven en la Bandeja), pero no son fotos: el bot no los numera ni los cuenta para imprimir.
 * Desde el 03/12/2026 el webhook marca `sticker: true`; los anteriores se reconocen por el formato
 * (los stickers de WhatsApp son WebP; las fotos llegan en JPEG).
 */
export function esSticker(tipo: string, media: unknown): boolean {
  if (tipo !== "IMAGEN" || typeof media !== "object" || media === null || Array.isArray(media)) return false;
  const m = media as { sticker?: unknown; mimeType?: unknown };
  return m.sticker === true || m.mimeType === "image/webp";
}
