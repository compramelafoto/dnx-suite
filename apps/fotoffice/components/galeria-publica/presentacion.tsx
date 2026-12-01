"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type SyntheticEvent } from "react";
import { vistasAction } from "@/app/galeria-cliente/[workspaceSlug]/[token]/acciones";
import { SEGUNDOS_POR_DIAPOSITIVA, idsAPrecargar, siguienteIndice } from "@/lib/galerias/presentacion-diapositivas";
import { MAX_VISTAS_POR_LOTE, type FotoPublica } from "@/lib/galerias/publico-tipos";
import { IconoCerrar } from "./iconos";

const sinMenu = (e: SyntheticEvent) => e.preventDefault();

export type PropsPresentacion = {
  /** Las fotos de la galería, en orden; los videos se saltean. */
  fotos: FotoPublica[];
  slug: string;
  token: string;
  /** Música de fondo (URL firmada), si el estudio puso una. */
  musicaUrl: string | null;
  onCerrar: () => void;
};

/**
 * Presentación de diapositivas a pantalla completa, sobre negro: una foto cada 4 segundos con fundido de 600 ms,
 * música opcional, pausa con espacio o con un toque, Esc o ✕ para salir. Se monta desde el toque de «▶ PRESENTACIÓN»,
 * que es lo que permite arrancar la música (los navegadores bloquean la reproducción automática).
 */
export function Presentacion({ fotos: todas, slug, token, musicaUrl, onCerrar }: PropsPresentacion) {
  const fotos = useMemo(() => todas.filter((f) => f.tipo === "FOTO"), [todas]);
  const ids = useMemo(() => fotos.map((f) => f.id), [fotos]);
  const [indice, setIndice] = useState(0);
  const [pausada, setPausada] = useState(false);
  const [vistas, setVistas] = useState<Record<string, string>>({});
  const [cargada, setCargada] = useState<string | null>(null);
  const [sinMovimiento, setSinMovimiento] = useState(false);
  const [silenciada, setSilenciada] = useState(false);
  const [musicaSuena, setMusicaSuena] = useState(false);

  const pedidas = useRef(new Set<string>());
  const reintentadas = useRef(new Set<string>());
  const audio = useRef<HTMLAudioElement | null>(null);
  const cierre = useRef<HTMLButtonElement>(null);
  const raiz = useRef<HTMLDivElement>(null);
  const previo = useRef<Element | null>(null);

  const actual = ids.length > 0 ? ids[Math.min(indice, ids.length - 1)] : null;

  const pedirVistas = useCallback(
    async (lista: string[]) => {
      const faltan = lista.filter((id) => !pedidas.current.has(id)).slice(0, MAX_VISTAS_POR_LOTE);
      if (faltan.length === 0) return;
      faltan.forEach((id) => pedidas.current.add(id));
      try {
        const r = await vistasAction(slug, token, faltan);
        if (r.ok) setVistas((v) => ({ ...v, ...r.urls }));
        else faltan.forEach((id) => pedidas.current.delete(id));
      } catch {
        faltan.forEach((id) => pedidas.current.delete(id));
      }
    },
    [slug, token],
  );

  // La actual y las próximas, por lote.
  useEffect(() => {
    if (actual === null) return;
    void pedirVistas([actual, ...idsAPrecargar(indice, ids)]);
  }, [actual, indice, ids, pedirVistas]);

  const avanzar = useCallback(() => setIndice((i) => siguienteIndice(i, ids.length)), [ids.length]);

  // Pasa a la siguiente a los 4 segundos de estar cargada la actual (y sólo si no está en pausa).
  useEffect(() => {
    if (pausada || actual === null || cargada !== actual || ids.length < 2) return;
    const t = setTimeout(avanzar, SEGUNDOS_POR_DIAPOSITIVA * 1000);
    return () => clearTimeout(t);
  }, [pausada, actual, cargada, ids.length, avanzar]);

  /** La vista firmada falló: se pide otra una sola vez; si vuelve a fallar, se salta esa foto. */
  const vistaFallida = useCallback(
    (id: string) => {
      if (reintentadas.current.has(id)) {
        if (id === actual && ids.length > 1) avanzar();
        return;
      }
      reintentadas.current.add(id);
      pedidas.current.delete(id);
      setVistas((v) => {
        const n = { ...v };
        delete n[id];
        return n;
      });
      void pedirVistas([id]);
    },
    [actual, ids.length, avanzar, pedirVistas],
  );

  // Respeta «reducir movimiento»: sin fundido, pero igual avanza.
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!mq) return;
    setSinMovimiento(mq.matches);
    const cambio = (e: MediaQueryListEvent) => setSinMovimiento(e.matches);
    mq.addEventListener("change", cambio);
    return () => mq.removeEventListener("change", cambio);
  }, []);

  // Música: arranca al montar (venimos del toque en «▶ PRESENTACIÓN»); si el navegador la frena, queda el botón.
  useEffect(() => {
    if (!musicaUrl) return;
    const el = new Audio(musicaUrl);
    el.loop = true;
    audio.current = el;
    el.play().then(
      () => setMusicaSuena(true),
      () => setMusicaSuena(false),
    );
    return () => {
      el.pause();
      el.removeAttribute("src");
      el.load();
      audio.current = null;
    };
  }, [musicaUrl]);

  const alternarMusica = useCallback(() => {
    const el = audio.current;
    if (!el) return;
    if (!musicaSuena) {
      el.muted = false;
      setSilenciada(false);
      el.play().then(
        () => setMusicaSuena(true),
        () => {},
      );
      return;
    }
    el.muted = !el.muted;
    setSilenciada(el.muted);
  }, [musicaSuena]);

  // Foco adentro al abrir y de vuelta al botón que la abrió al cerrar; sin scroll de fondo.
  useEffect(() => {
    previo.current = document.activeElement;
    cierre.current?.focus();
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = antes;
      if (previo.current instanceof HTMLElement) previo.current.focus();
    };
  }, []);

  // Teclado: Esc cierra, espacio pausa, Tab no sale del diálogo.
  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onCerrar();
      } else if (e.key === " " || e.key === "Spacebar") {
        // Con un botón enfocado, el espacio es del botón.
        if ((e.target as HTMLElement | null)?.tagName === "BUTTON") return;
        e.preventDefault();
        setPausada((p) => !p);
      } else if (e.key === "Tab") {
        const botones = Array.from(raiz.current?.querySelectorAll<HTMLElement>("button") ?? []);
        if (botones.length === 0) return;
        const primero = botones[0];
        const ultimo = botones[botones.length - 1];
        const enfocado = document.activeElement;
        if (!raiz.current?.contains(enfocado)) {
          e.preventDefault();
          primero.focus();
        } else if (e.shiftKey && enfocado === primero) {
          e.preventDefault();
          ultimo.focus();
        } else if (!e.shiftKey && enfocado === ultimo) {
          e.preventDefault();
          primero.focus();
        }
      }
    }
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [onCerrar]);

  const foto = actual ? fotos.find((f) => f.id === actual) : null;
  const vista = actual ? vistas[actual] : undefined;
  const lista = cargada === actual && !!vista;

  return (
    <div
      ref={raiz}
      role="dialog"
      aria-modal="true"
      aria-label="Presentación de diapositivas"
      className="fo-gal fo-gal-oscuro fixed inset-0 z-50 flex select-none flex-col bg-black text-white"
      onContextMenu={sinMenu}
    >
      <div
        role="button"
        className="relative min-h-0 flex-1 cursor-pointer"
        onClick={() => setPausada((p) => !p)}
        aria-label={pausada ? "Reanudar la presentación" : "Pausar la presentación"}
      >
        {foto ? (
          <div key={foto.id} className="absolute inset-0 p-1 sm:p-4">
            {vista ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={vista}
                alt=""
                draggable={false}
                referrerPolicy="no-referrer"
                onContextMenu={sinMenu}
                onDragStart={sinMenu}
                onLoad={() => setCargada(foto.id)}
                onError={() => vistaFallida(foto.id)}
                style={{ transitionDuration: sinMovimiento ? "0ms" : "600ms" }}
                className={`absolute inset-0 h-full w-full object-contain transition-opacity [-webkit-touch-callout:none] ${lista ? "opacity-100" : "opacity-0"}`}
              />
            ) : null}
            {!lista ? <p className="fo-gal-cap absolute bottom-1/2 left-1/2 -translate-x-1/2 opacity-70">Cargando…</p> : null}
          </div>
        ) : (
          <p className="fo-gal-cap absolute inset-0 flex items-center justify-center opacity-70">No hay fotos para mostrar.</p>
        )}
        {pausada ? (
          <p role="status" className="fo-gal-cap pointer-events-none absolute left-1/2 top-4 -translate-x-1/2 border border-white/40 bg-black/60 px-3 py-1">
            En pausa
          </p>
        ) : null}
      </div>

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
        <p className="fo-gal-cap pointer-events-none opacity-70" aria-live="off">
          {ids.length > 0 ? `${Math.min(indice, ids.length - 1) + 1} / ${ids.length}` : ""}
        </p>
        <div className="pointer-events-auto flex items-center gap-2">
          {musicaUrl ? (
            <button type="button" onClick={alternarMusica} aria-pressed={musicaSuena && !silenciada} className="fo-gal-btn fo-gal-btn-chico">
              {!musicaSuena ? "♪ Activar música" : silenciada ? "♪ Con sonido" : "♪ Silenciar"}
            </button>
          ) : null}
          <button ref={cierre} type="button" onClick={onCerrar} aria-label="Cerrar la presentación" className="fo-gal-btn fo-gal-btn-chico">
            <IconoCerrar width={16} height={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
