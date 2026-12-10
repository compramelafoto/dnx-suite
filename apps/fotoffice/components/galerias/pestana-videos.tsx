"use client";

import { useState } from "react";
import { agregarVideoYoutubeAction, moverVideoYoutubeAction, quitarVideoYoutubeAction } from "@/app/actions/galerias";
import {
  MAX_TITULO_VIDEO_YOUTUBE,
  MAX_VIDEOS_YOUTUBE_POR_GALERIA,
  enlaceDeVideoYoutube,
  miniaturaDeVideoYoutube,
  type VideoYoutubeGaleria,
} from "@/lib/galerias/videos-youtube-reglas";

/**
 * Pestaña «Videos» de la ficha de la galería: los enlaces de YouTube que ve el cliente en la sección «Videos»
 * de su galería. Se pega el enlace (cualquier forma de «Compartir» de YouTube) y, si se quiere, un título.
 * Cada cambio se guarda al instante. Quitar un video de acá no lo borra de YouTube.
 */
export function PestanaVideos({
  galeriaId,
  videosIniciales,
  puedeGestionar,
}: {
  galeriaId: string;
  videosIniciales: VideoYoutubeGaleria[];
  puedeGestionar: boolean;
}) {
  const [videos, setVideos] = useState(videosIniciales);
  const [enlace, setEnlace] = useState("");
  const [titulo, setTitulo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function correr(accion: () => Promise<{ ok: true; videos: VideoYoutubeGaleria[] } | { ok: false; error: string }>): Promise<boolean> {
    setOcupado(true);
    setError(null);
    try {
      const r = await accion();
      if (!r.ok) {
        setError(r.error);
        return false;
      }
      setVideos(r.videos);
      return true;
    } catch {
      setError("No pudimos guardar el cambio. Probá de nuevo en un momento.");
      return false;
    } finally {
      setOcupado(false);
    }
  }

  async function agregar(e: React.FormEvent) {
    e.preventDefault();
    if (await correr(() => agregarVideoYoutubeAction(galeriaId, { enlace, titulo }))) {
      setEnlace("");
      setTitulo("");
    }
  }

  return (
    <section aria-labelledby="videos-galeria" className="fo-card space-y-4 p-4">
      <div className="space-y-1">
        <h2 id="videos-galeria" className="text-base font-semibold">
          Videos de YouTube
        </h2>
        <p className="text-sm text-[var(--fo-muted)]">
          El cliente los ve en la sección «Videos» de su galería, arriba de las fotos, y puede compartirlos. Sirven los
          videos públicos y los «no listados». Hasta {MAX_VIDEOS_YOUTUBE_POR_GALERIA} por galería.
        </p>
      </div>

      {videos.length === 0 ? (
        <p className="text-sm text-[var(--fo-muted)]">Esta galería todavía no tiene videos.</p>
      ) : (
        <ol className="space-y-2">
          {videos.map((v, i) => (
            <li key={v.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--fo-border)] p-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- miniatura de YouTube */}
              <img src={miniaturaDeVideoYoutube(v.youtubeId)} alt="" className="h-14 w-24 shrink-0 rounded object-cover" loading="lazy" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{v.titulo ?? "Sin título (se muestra el nombre de la galería)"}</p>
                <a href={enlaceDeVideoYoutube(v.youtubeId)} target="_blank" rel="noopener noreferrer" className="text-xs text-[var(--fo-muted)] underline">
                  {enlaceDeVideoYoutube(v.youtubeId)}
                </a>
              </div>
              {puedeGestionar ? (
                <div className="flex gap-1">
                  <button type="button" className="fo-btn fo-btn-secondary text-xs" disabled={ocupado || i === 0} aria-label="Subir" onClick={() => void correr(() => moverVideoYoutubeAction(galeriaId, v.id, "ARRIBA"))}>
                    ↑
                  </button>
                  <button type="button" className="fo-btn fo-btn-secondary text-xs" disabled={ocupado || i === videos.length - 1} aria-label="Bajar" onClick={() => void correr(() => moverVideoYoutubeAction(galeriaId, v.id, "ABAJO"))}>
                    ↓
                  </button>
                  <button type="button" className="fo-btn fo-btn-secondary text-xs" disabled={ocupado} onClick={() => void correr(() => quitarVideoYoutubeAction(galeriaId, v.id))}>
                    Quitar
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      )}

      {puedeGestionar ? (
        <form onSubmit={agregar} className="space-y-2 rounded-lg border border-dashed border-[var(--fo-border)] p-3" aria-label="Agregar un video">
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <div className="fo-field-stack">
              <label className="fo-label" htmlFor="video-nuevo-enlace">Enlace de YouTube</label>
              <input id="video-nuevo-enlace" className="fo-input" placeholder="https://youtu.be/…" value={enlace} onChange={(e) => setEnlace(e.target.value)} required />
            </div>
            <div className="fo-field-stack">
              <label className="fo-label" htmlFor="video-nuevo-titulo">Título (opcional)</label>
              <input id="video-nuevo-titulo" className="fo-input" placeholder="Por ejemplo: El vals" maxLength={MAX_TITULO_VIDEO_YOUTUBE} value={titulo} onChange={(e) => setTitulo(e.target.value)} />
            </div>
          </div>
          <button type="submit" className="fo-btn fo-btn-primary text-xs" disabled={ocupado || enlace.trim() === ""}>
            Agregar video
          </button>
        </form>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : null}
    </section>
  );
}
