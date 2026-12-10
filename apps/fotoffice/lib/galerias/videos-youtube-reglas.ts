/**
 * Videos de YouTube de una galería (sección «Videos» de la galería del cliente). Reglas PURAS: sirven en el
 * panel, en la página pública y en el servidor. Sin base ni red.
 */
import { leerEnlaceDeYoutube } from "@/lib/courses-video/youtube";

/** Tope de videos por galería (lo valida el código, no la base). */
export const MAX_VIDEOS_YOUTUBE_POR_GALERIA = 40;
/** Largo máximo del título que se muestra debajo del video (CHECK en el SQL). */
export const MAX_TITULO_VIDEO_YOUTUBE = 120;

export const MENSAJES_VIDEO_YOUTUBE = {
  titulo: `El título puede tener hasta ${MAX_TITULO_VIDEO_YOUTUBE} letras.`,
  repetido: "Ese video ya está en esta galería.",
  tope: `Una galería puede tener hasta ${MAX_VIDEOS_YOUTUBE_POR_GALERIA} videos.`,
  noExiste: "No encontramos ese video.",
} as const;

/** Un video tal como lo ven el panel y el cliente. */
export type VideoYoutubeGaleria = { id: string; youtubeId: string; titulo: string | null };

export type DatosVideoYoutube = { ok: true; youtubeId: string; titulo: string | null } | { ok: false; error: string };

/** Valida lo que manda el panel: el enlace (cualquier forma de compartir de YouTube) y un título opcional. */
export function leerDatosVideoYoutube(datos: unknown): DatosVideoYoutube {
  if (!datos || typeof datos !== "object" || Array.isArray(datos)) return { ok: false, error: "Los datos no son válidos." };
  const d = datos as Record<string, unknown>;
  const enlace = leerEnlaceDeYoutube(typeof d.enlace === "string" ? d.enlace : "");
  if (!enlace.ok) return enlace;
  if (d.titulo != null && typeof d.titulo !== "string") return { ok: false, error: MENSAJES_VIDEO_YOUTUBE.titulo };
  const titulo = typeof d.titulo === "string" ? d.titulo.trim().replace(/\s+/g, " ") : "";
  if (titulo.length > MAX_TITULO_VIDEO_YOUTUBE) return { ok: false, error: MENSAJES_VIDEO_YOUTUBE.titulo };
  return { ok: true, youtubeId: enlace.id, titulo: titulo === "" ? null : titulo };
}

/** Enlace para abrir el video en YouTube (el que se copia para compartir). */
export function enlaceDeVideoYoutube(youtubeId: string): string {
  return `https://youtu.be/${youtubeId}`;
}

/** Reproductor que arranca al abrirlo (se carga recién cuando el cliente toca la miniatura). */
export function reproductorDeVideoYoutube(youtubeId: string): string {
  return `https://www.youtube-nocookie.com/embed/${youtubeId}?rel=0&modestbranding=1&autoplay=1&playsinline=1`;
}

/** Miniatura grande (480×360, existe para todos los videos). */
export function miniaturaDeVideoYoutube(youtubeId: string): string {
  return `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`;
}
