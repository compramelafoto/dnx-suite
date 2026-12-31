/**
 * Qué archivos del chat necesita el bot de fotógrafos: los audios a pasar a texto y las capturas
 * del último bloque del fotógrafo (lo que hay que contestar). Módulo PURO.
 */
import { charlaActual, type MensajeChat } from "../bot/historial";

export type MensajeConId = MensajeChat & { id: string };

const TIPOS_IMAGEN = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
/** Lo que acepta la API del modelo por imagen. */
export const MAX_BYTES_IMAGEN = 5 * 1024 * 1024;
export const MAX_IMAGENES = 4;
const MAX_AUDIOS = 5;

type Media = { descarga?: string; clave?: string; mimeType?: string; bytes?: number; transcripcion?: string };
const mediaDe = (m: MensajeChat): Media | null => (m.media && typeof m.media === "object" && !Array.isArray(m.media) ? (m.media as Media) : null);
const deLaCharla = (m: MensajeChat) => m.direccion !== "SISTEMA" && m.direccion !== "NOTA" && m.autor !== "SISTEMA";

/** Los mensajes del fotógrafo desde lo último que le dijimos (en orden). */
export function ultimoBloqueDelCliente<T extends MensajeChat>(mensajes: readonly T[]): T[] {
  const charla = charlaActual(mensajes) as readonly T[];
  const bloque: T[] = [];
  for (let i = charla.length - 1; i >= 0; i--) {
    const m = charla[i]!;
    if (!deLaCharla(m)) continue;
    if (m.direccion !== "ENTRANTE") break;
    bloque.unshift(m);
  }
  return bloque;
}

/** Audios de la charla actual, ya bajados y sin pasar a texto (los más nuevos). */
export function audiosParaTranscribir(mensajes: readonly MensajeConId[]): { id: string; clave: string; mime: string; media: Record<string, unknown> }[] {
  const salida = [];
  for (const m of charlaActual(mensajes) as readonly MensajeConId[]) {
    const media = mediaDe(m);
    if (m.direccion !== "ENTRANTE" || m.tipo !== "AUDIO" || !media) continue;
    if (media.descarga !== "LISTO" || !media.clave || typeof media.transcripcion === "string") continue;
    salida.push({ id: m.id, clave: media.clave, mime: media.mimeType ?? "audio/ogg", media: media as Record<string, unknown> });
  }
  return salida.slice(-MAX_AUDIOS);
}

/** Las capturas o fotos del último bloque que el modelo puede mirar. */
export function imagenesDelBloque(mensajes: readonly MensajeConId[]): { id: string; clave: string; mime: string }[] {
  const salida = [];
  for (const m of ultimoBloqueDelCliente(mensajes)) {
    const media = mediaDe(m);
    if (!media || media.descarga !== "LISTO" || !media.clave) continue;
    const mime = (media.mimeType ?? (m.tipo === "IMAGEN" ? "image/jpeg" : "")).split(";")[0]!.trim();
    if (!TIPOS_IMAGEN.has(mime)) continue;
    if (typeof media.bytes === "number" && media.bytes > MAX_BYTES_IMAGEN) continue;
    salida.push({ id: m.id, clave: media.clave, mime });
  }
  return salida.slice(-MAX_IMAGENES);
}
