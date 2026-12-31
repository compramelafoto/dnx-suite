/**
 * Mensajes para el fotógrafo cuando una foto supera el peso máximo del álbum.
 * Tienen que decir, sin vueltas: qué foto, cuánto pesa, cuál es el máximo y qué hacer.
 */

/** Frase común a todos los avisos de peso: sirve para reconocerlos en el resumen. */
export const ALBUM_PHOTO_SIZE_ERROR_MARK = "el máximo permitido por foto";

/** Peso legible en megas, con coma decimal (14,2 MB). */
export function formatPhotoMb(bytes: number): string {
  const mb = bytes / 1024 / 1024;
  return `${mb.toLocaleString("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;
}

/** Una foto JPG pesada que no se pudo achicar sola por debajo del máximo. */
export function oversizedNotReducibleMessage(maxMb: number): string {
  return `Esta foto pesa más de ${maxMb} MB, ${ALBUM_PHOTO_SIZE_ERROR_MARK}, y no se pudo achicar sola. Exportala más liviana (menos de ${maxMb} MB) desde tu programa de edición y volvé a subirla.`;
}

/**
 * Antes de empezar: hay fotos pesadas que no son JPG (PNG, HEIC, WEBP),
 * que no se pueden achicar solas. No se sube ninguna de la tanda.
 */
export function oversizedBatchMessage(
  files: ReadonlyArray<{ name: string; size: number }>,
  maxMb: number,
): string {
  const lista = files
    .slice(0, 5)
    .map((f) => `${f.name} (${formatPhotoMb(f.size)})`)
    .join(", ");
  const resto = files.length > 5 ? ` y ${files.length - 5} más` : "";
  const cuantas =
    files.length === 1
      ? `1 foto pesa más de ${maxMb} MB, ${ALBUM_PHOTO_SIZE_ERROR_MARK}`
      : `${files.length} fotos pesan más de ${maxMb} MB, ${ALBUM_PHOTO_SIZE_ERROR_MARK}`;
  return `No se subió ninguna foto: ${cuantas}: ${lista}${resto}. Como no son JPG, el sistema no puede achicarlas solo. Exportalas en JPG o más livianas (menos de ${maxMb} MB cada una) y volvé a subir la tanda.`;
}

/** Reconoce el aviso nuevo y el del servidor («El archivo supera el límite de 10MB.»). */
export function isPhotoSizeError(error: string | null | undefined): boolean {
  if (!error) return false;
  return error.includes(ALBUM_PHOTO_SIZE_ERROR_MARK) || /supera el l[ií]mite de \d+ ?MB/i.test(error);
}

/** Resumen al terminar la tanda cuando algunas fotos fallaron. */
export function uploadFailureSummary(
  successCount: number,
  failed: ReadonlyArray<{ error: string }>,
  maxMb: number,
): string {
  const porPeso = failed.filter((f) => isPhotoSizeError(f.error)).length;
  const otras = failed.length - porPeso;
  const partes: string[] = [];
  if (successCount > 0) partes.push(`Se subieron ${successCount.toLocaleString("es-AR")} foto(s).`);
  if (porPeso > 0) {
    partes.push(
      porPeso === 1
        ? `1 foto no se subió porque pesa más de ${maxMb} MB, ${ALBUM_PHOTO_SIZE_ERROR_MARK}: exportala más liviana y volvé a subirla.`
        : `${porPeso.toLocaleString("es-AR")} fotos no se subieron porque pesan más de ${maxMb} MB, ${ALBUM_PHOTO_SIZE_ERROR_MARK}: exportalas más livianas y volvé a subirlas.`,
    );
  }
  if (otras > 0) {
    partes.push(
      successCount === 0 && porPeso === 0
        ? `No se pudo subir ninguna foto. ${failed[0]?.error ?? ""}`.trim()
        : otras === 1
          ? "1 foto no se pudo subir por otro motivo. Podés reintentarla."
          : `${otras.toLocaleString("es-AR")} fotos no se pudieron subir por otro motivo. Podés reintentarlas.`,
    );
  }
  return partes.join(" ");
}
