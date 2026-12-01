"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type SyntheticEvent } from "react";
import { vistasAction } from "@/app/galeria-cliente/[workspaceSlug]/[token]/acciones";
import { SEGUNDOS_POR_DIAPOSITIVA, idsAPedir, siguienteIndice } from "@/lib/galerias/presentacion-diapositivas";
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
  // Fotos que el servidor no devolvió (borradas, ocultas, sin firma): se saltean y no se vuelven a pedir.
  const [noDisponibles, setNoDisponibles] = useState<ReadonlySet<string>>(() => new Set());
  const ids = useMemo(() => fotos.filter((f) => !noDisponibles.has(f.id)).map((f) => f.id), [fotos, noDisponibles]);
  const [indice, setIndice] = useState(0);
  const [pausada, setPausada] = useState(false);
  const [vistas, setVistas] = useState<Record<string, string>>({});
  const [cargada, setCargada] = useState<string | null>(null);
  const [sinMovimiento, setSinMovimiento] = useState(false);
  const [silenciada, setSilenciada] = useState(false);
  const [musicaSuena, setMusicaSuena] = useState(false);

  const [aviso, setAviso] = useState<string | null>(null);

  /** Momento en que llegó la URL de cada foto (las firmas duran 1 h: se renuevan antes de que venzan). */
  const llegadas = useRef<Record<string, number>>({});
  const enCamino = useRef(new Set<string>());
  const noDispRef = useRef(new Set<string>());
  /** URL con la que ya se reintentó cada foto: una URL nueva que falla vuelve a tener su reintento. */
  const reintentadas = useRef(new Map<string, string>());
  const fallosSeguidos = useRef(0);
  const audio = useRef<HTMLAudioElement | null>(null);
  const cierre = useRef<HTMLButtonElement>(null);
  const raiz = useRef<HTMLDivElement>(null);
  const previo = useRef<Element | null>(null);

  const actual = ids.length > 0 ? ids[Math.min(indice, ids.length - 1)] : null;

  const pedirVistas = useCallback(
    async (lista: string[]) => {
      const faltan = lista.filter((id) => !enCamino.current.has(id)).slice(0, MAX_VISTAS_POR_LOTE);
      if (faltan.length === 0) return;
      faltan.forEach((id) => enCamino.current.add(id));
      try {
        const r = await vistasAction(slug, token, faltan);
        if (r.ok) {
          const ahora = Date.now();
          const nuevas = Object.keys(r.urls);
          for (const id of nuevas) llegadas.current[id] = ahora;
          // Sólo se toca el estado si llegó algo: si no, el efecto de pedidos volvería a correr en bucle.
          if (nuevas.length > 0) setVistas((v) => ({ ...v, ...r.urls }));
          const faltantes = faltan.filter((id) => !(id in r.urls));
          if (faltantes.length > 0) {
            faltantes.forEach((id) => noDispRef.current.add(id));
            setNoDisponibles(new Set(noDispRef.current));
          }
        }
      } catch {
        // Se vuelve a intentar en la próxima diapositiva.
      }
      faltan.forEach((id) => enCamino.current.delete(id));
    },
    [slug, token],
  );

  // Pide por lotes (hasta 12) cuando quedan pocas por delante y renueva las que están por vencer.
  useEffect(() => {
    if (actual === null) return;
    const lista = idsAPedir({ actual: indice, ids, llegadas: llegadas.current, enCamino: enCamino.current, noDisponibles: noDispRef.current, ahora: Date.now() });
    if (lista.length > 0) void pedirVistas(lista);
  }, [actual, indice, ids, vistas, pedirVistas]);

  const avanzar = useCallback(() => setIndice((i) => siguienteIndice(i, ids.length)), [ids.length]);

  // Pasa a la siguiente a los 4 segundos de estar cargada la actual (y sólo si no está en pausa).
  useEffect(() => {
    if (pausada || actual === null || cargada !== actual || ids.length < 2) return;
    const t = setTimeout(avanzar, SEGUNDOS_POR_DIAPOSITIVA * 1000);
    return () => clearTimeout(t);
  }, [pausada, actual, cargada, ids.length, avanzar]);

  /** La vista falló: se pide otra una sola vez por URL; si vuelve a fallar se salta la foto, y si fallan todas se frena. */
  const vistaFallida = useCallback(
    (id: string, url: string) => {
      if (reintentadas.current.get(id) === url) {
        fallosSeguidos.current += 1;
        if (fallosSeguidos.current >= Math.min(ids.length, 5)) {
          setPausada(true);
          setAviso("No pudimos cargar las fotos. Revisá tu conexión y tocá para reanudar.");
          fallosSeguidos.current = 0;
          return;
        }
        if (id === actual && ids.length > 1) avanzar();
        return;
      }
      reintentadas.current.set(id, url);
      delete llegadas.current[id];
      // Se saca la vista para que, aunque la URL nueva sea igual, la imagen se vuelva a cargar.
      setVistas((v) => {
        const n = { ...v };
        delete n[id];
        return n;
      });
      void pedirVistas([id]);
    },
    [actual, ids.length, avanzar, pedirVistas],
  );

  /** Pausa/reanuda. Si estaba frenada por errores, al reanudar se descarta lo fallido y se sigue (o se vuelve a pedir si es la única). */
  const alternarPausa = useCallback(() => {
    if (pausada && aviso) {
      setAviso(null);
      setPausada(false);
      fallosSeguidos.current = 0;
      if (actual !== null) {
        delete llegadas.current[actual];
        reintentadas.current.delete(actual);
        if (ids.length > 1) avanzar();
        else
          setVistas((v) => {
            const n = { ...v };
            delete n[actual];
            return n;
          });
      }
      return;
    }
    setPausada((p) => !p);
  }, [pausada, aviso, actual, ids.length, avanzar]);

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
    raiz.current?.focus();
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
        // Espacio pausa o reanuda en todos lados, salvo sobre el botón de música (que es suyo).
        if ((e.target as HTMLElement | null)?.dataset?.musica === "1") return;
        e.preventDefault();
        alternarPausa();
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
  }, [onCerrar, alternarPausa]);

  const foto = actual ? fotos.find((f) => f.id === actual) : null;
  const vista = actual ? vistas[actual] : undefined;
  const lista = cargada === actual && !!vista;

  return (
    <div
      ref={raiz}
      role="dialog"
      aria-modal="true"
      aria-label="Presentación de diapositivas"
      tabIndex={-1}
      className="fo-gal fo-gal-oscuro fixed inset-0 z-50 flex select-none flex-col bg-black text-white outline-none"
      onContextMenu={sinMenu}
    >
      <div
        role="button"
        className="relative min-h-0 flex-1 cursor-pointer"
        onClick={() => {
          alternarPausa();
        }}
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
                onLoad={() => {
                  fallosSeguidos.current = 0;
                  setCargada(foto.id);
                }}
                onError={() => vistaFallida(foto.id, vista)}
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
          <p role="status" className="fo-gal-cap pointer-events-none absolute left-1/2 top-14 max-w-[90%] -translate-x-1/2 text-center border border-white/40 bg-black/60 px-3 py-1">
            {aviso ?? "En pausa"}
          </p>
        ) : null}
      </div>

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
        <p className="fo-gal-cap pointer-events-none opacity-70" aria-live="off">
          {ids.length > 0 ? `${Math.min(indice, ids.length - 1) + 1} / ${ids.length}` : ""}
        </p>
        <div className="pointer-events-auto flex items-center gap-2">
          {musicaUrl ? (
            <button type="button" data-musica="1" onClick={alternarMusica} aria-pressed={musicaSuena && !silenciada} className="fo-gal-btn fo-gal-btn-chico">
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
