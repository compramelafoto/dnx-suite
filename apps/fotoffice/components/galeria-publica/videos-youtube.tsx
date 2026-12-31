"use client";

import { useState } from "react";
import {
  enlaceDeVideoYoutube,
  miniaturaDeVideoYoutube,
  reproductorDeVideoYoutube,
  type VideoYoutubeGaleria,
} from "@/lib/galerias/videos-youtube-reglas";

/**
 * Sección «Videos» de la galería del cliente: los videos de YouTube que compartió el estudio. Cada uno es una
 * miniatura con play; el reproductor (youtube-nocookie) se carga recién cuando el cliente la toca, así la
 * galería no pide nada a YouTube hasta entonces. «Compartir» usa el menú del teléfono o copia el enlace.
 */
export function VideosYoutube({ videos, nombreGaleria }: { videos: readonly VideoYoutubeGaleria[]; nombreGaleria: string }) {
  if (videos.length === 0) return null;
  return (
    <section id="videos" aria-labelledby="videos-titulo" className="scroll-mt-4 space-y-4">
      <h2 id="videos-titulo" className="fo-gal-titulo text-[28px]">
        Videos
      </h2>
      <ul className={`grid gap-5 ${videos.length > 1 ? "md:grid-cols-2" : "max-w-4xl"}`}>
        {videos.map((v) => (
          <li key={v.id}>
            <VideoYoutube video={v} nombreGaleria={nombreGaleria} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function VideoYoutube({ video, nombreGaleria }: { video: VideoYoutubeGaleria; nombreGaleria: string }) {
  const [reproduciendo, setReproduciendo] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const titulo = video.titulo ?? nombreGaleria;
  const enlace = enlaceDeVideoYoutube(video.youtubeId);

  async function compartir() {
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: titulo, url: enlace });
        return;
      }
      await navigator.clipboard.writeText(enlace);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 3000);
    } catch {
      // El cliente cerró el menú de compartir: no hay nada que avisar.
    }
  }

  return (
    <figure className="space-y-2">
      <div className="relative aspect-video w-full overflow-hidden bg-black">
        {reproduciendo ? (
          <iframe
            src={reproductorDeVideoYoutube(video.youtubeId)}
            title={titulo}
            className="absolute inset-0 h-full w-full"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        ) : (
          <button type="button" onClick={() => setReproduciendo(true)} className="group absolute inset-0 h-full w-full" aria-label={`Ver el video: ${titulo}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- miniatura de YouTube, fuera de nuestro almacenamiento */}
            <img src={miniaturaDeVideoYoutube(video.youtubeId)} alt="" loading="lazy" className="h-full w-full object-cover opacity-90 transition group-hover:opacity-100" />
            <span aria-hidden className="absolute inset-0 m-auto flex h-16 w-16 items-center justify-center border border-white/80 bg-black/50 text-2xl text-white transition group-hover:bg-black/70">
              ▶
            </span>
          </button>
        )}
      </div>
      <figcaption className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm">{titulo}</span>
        <span className="flex gap-2">
          <button type="button" onClick={compartir} className="fo-gal-btn fo-gal-btn-chico">
            {copiado ? "Enlace copiado" : "Compartir"}
          </button>
          <a href={enlace} target="_blank" rel="noopener noreferrer" className="fo-gal-btn fo-gal-btn-chico">
            Abrir en YouTube
          </a>
        </span>
      </figcaption>
    </figure>
  );
}
