"use client";

import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { PROPORCION_DE_RESERVA, filasJustificadas } from "@/lib/galerias/grilla-justificada";
import type { EstiloGrilla } from "@/lib/galerias/presentacion";
import type { FotoPublica } from "@/lib/galerias/publico-tipos";
import { IconoCheck, IconoComentario, IconoDescarga, IconoPlay } from "./iconos";

const sinMenu = (e: React.SyntheticEvent) => e.preventDefault();

/** Separación entre fotos de la grilla justificada, en px. */
export const SEPARACION_JUSTIFICADA = 6;
/** Alto buscado de cada fila: 240px en la computadora (≥1024px), 140px en el celular. */
export const ALTO_FILA_COMPU = 240;
export const ALTO_FILA_CELU = 140;
const ANCHO_COMPU = 1024;

/** Tapa genérica de un video: no hay miniatura ni se conoce la duración. */
export function TapaVideo() {
  return (
    <span className="flex h-full w-full flex-col items-center justify-center gap-1 bg-[#1a1a1a] text-white" role="img" aria-label="Video">
      <span className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-white/80">
        <IconoPlay width={24} height={24} />
      </span>
      <span className="text-xs opacity-80">Video</span>
    </span>
  );
}

/** Lo que comparten todas las celdas de una grilla (cuadrada, justificada o relato). */
export type PropsCeldas = {
  /** Posición de cada foto en la galería completa (el número que ve el cliente). */
  indices: ReadonlyMap<string, number>;
  seleccionadas: ReadonlySet<string>;
  comentariosPorFoto: ReadonlyMap<string, number>;
  /** Fotos ya pagadas por el cliente. */
  pagadas: ReadonlySet<string>;
  /** Fotos cuyo original puede bajar el cliente. */
  descargables: ReadonlySet<string>;
  editable: boolean;
  onAbrir: (id: string) => void;
  onAlternar: (id: string) => void;
  onDescargar: (id: string) => void;
};

type CeldaProps = {
  foto: FotoPublica;
  numero: number;
  seleccionada: boolean;
  comentarios: number;
  comprada: boolean;
  descargable: boolean;
  editable: boolean;
  onAbrir: (id: string) => void;
  onAlternar: (id: string) => void;
  onDescargar: (id: string) => void;
  /** Forma del hueco (la pone cada estilo de grilla). */
  className?: string;
  /** Medida fija en px (grilla justificada ya medida). Son números para no romper la memoización. */
  ancho?: number;
  alto?: number;
  /** Proporción con la que crece en las filas flexibles de respaldo (antes de medir). */
  crecer?: number;
  /** Proporción fija del hueco (ancho/alto), p. ej. la foto ancha del relato. */
  proporcionHueco?: number;
};

/**
 * Una miniatura: se abre al tocarla (o con Enter) y se elige con el círculo de arriba (o con la barra espaciadora,
 * ver `useAtajosGrilla`). Un video muestra la tapa con el
 * ícono de play. Memoizada: elegir una no redibuja las demás.
 */
export const Celda = memo(function Celda({
  foto,
  numero,
  seleccionada,
  comentarios,
  comprada,
  descargable,
  editable,
  onAbrir,
  onAlternar,
  onDescargar,
  className = "aspect-square",
  ancho,
  alto,
  crecer,
  proporcionHueco,
}: CeldaProps) {
  const esVideo = foto.tipo === "VIDEO";
  const que = esVideo ? "el video" : "la foto";
  const style: CSSProperties | undefined =
    crecer !== undefined
      ? { flexGrow: crecer, flexBasis: `calc(var(--alto-fila) * ${crecer.toFixed(4)})` }
      : ancho !== undefined && alto !== undefined
        ? { width: ancho, height: alto }
        : proporcionHueco !== undefined
          ? { aspectRatio: proporcionHueco.toFixed(4) }
          : undefined;
  return (
    <li
      className={`fo-gal-hueco relative overflow-hidden [contain-intrinsic-size:160px] [content-visibility:auto] ${className} ${
        seleccionada ? "ring-4 ring-inset ring-[var(--gal-hecho)]" : ""
      }`}
      style={style}
      data-seleccionada={seleccionada ? "true" : undefined}
      data-foto-id={foto.id}
    >
      <button
        type="button"
        onClick={() => onAbrir(foto.id)}
        aria-label={`${esVideo ? "Ver el video" : "Ver la foto"} ${numero}${seleccionada ? " (elegida)" : ""}`}
        className="fo-gal-ver absolute inset-0 block h-full w-full"
        data-ver=""
        onContextMenu={sinMenu}
      >
        {esVideo ? (
          <TapaVideo />
        ) : foto.thumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={foto.thumbUrl}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            onContextMenu={sinMenu}
            onDragStart={sinMenu}
            referrerPolicy="no-referrer"
            width={foto.width ?? undefined}
            height={foto.height ?? undefined}
            className="h-full w-full select-none object-cover [-webkit-touch-callout:none]"
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-xs opacity-60">Sin vista previa</span>
        )}
      </button>
      {editable || seleccionada ? (
        <button
          type="button"
          onClick={() => onAlternar(foto.id)}
          disabled={!editable}
          aria-pressed={seleccionada}
          aria-label={seleccionada ? `Quitar ${que} ${numero} de mi selección` : `Elegir ${que} ${numero}`}
          data-elegir=""
          className={`absolute right-1 top-1 flex h-9 w-9 items-center justify-center rounded-full border-2 shadow ${
            seleccionada ? "border-white bg-[var(--gal-hecho)] text-white" : "border-white/90 bg-black/35 text-transparent hover:text-white/80"
          } disabled:cursor-default`}
        >
          <IconoCheck />
        </button>
      ) : null}
      {descargable ? (
        <button
          type="button"
          onClick={() => onDescargar(foto.id)}
          aria-label={`Descargar ${que} ${numero} en alta`}
          className="fo-gal-cap absolute left-1 top-1 flex h-9 items-center gap-1 bg-black/60 px-3 text-white"
        >
          <IconoDescarga width={14} height={14} />
          Descargar
        </button>
      ) : null}
      {comprada ? (
        <span className="fo-gal-cap pointer-events-none absolute bottom-1 right-1 bg-[var(--gal-hecho)] px-2 py-0.5 text-white">Comprada</span>
      ) : null}
      {comentarios > 0 ? (
        <span className="pointer-events-none absolute bottom-1 left-1 inline-flex items-center gap-1 bg-black/60 px-2 py-0.5 text-xs text-white">
          <IconoComentario width={12} height={12} />
          {comentarios}
        </span>
      ) : null}
    </li>
  );
});

/** Las props de la celda de una foto (lo que cambia por foto sale de los conjuntos). */
export function propsDeCelda(f: FotoPublica, p: PropsCeldas) {
  return {
    foto: f,
    numero: (p.indices.get(f.id) ?? 0) + 1,
    seleccionada: p.seleccionadas.has(f.id),
    comentarios: p.comentariosPorFoto.get(f.id) ?? 0,
    comprada: p.pagadas.has(f.id),
    descargable: p.descargables.has(f.id),
    editable: p.editable,
    onAbrir: p.onAbrir,
    onAlternar: p.onAlternar,
    onDescargar: p.onDescargar,
  };
}

/** Ancho/alto de la foto; sin medidas, la de reserva. */
export const proporcion = (f: FotoPublica) => {
  const r = f.width && f.height ? f.width / f.height : NaN;
  return Number.isFinite(r) && r > 0 ? r : PROPORCION_DE_RESERVA;
};

/**
 * Grilla justificada (filas de igual ancho). Mide el contenedor con un ResizeObserver y arma las filas con
 * `filasJustificadas`. Antes de la primera medida (y en el servidor) usa filas flexibles de CSS con el
 * mismo alto buscado, así lo que llega del servidor coincide y no salta.
 */
function GrillaJustificada({ fotos, ...p }: PropsCeldas & { fotos: FotoPublica[] }) {
  const caja = useRef<HTMLDivElement>(null);
  const [medida, setMedida] = useState<{ ancho: number; alto: number } | null>(null);

  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const medir = () => {
      const ancho = Math.floor(el.clientWidth);
      const alto = window.innerWidth >= ANCHO_COMPU ? ALTO_FILA_COMPU : ALTO_FILA_CELU;
      // Sólo se redibuja si cambió el ancho (en px enteros) o el alto buscado.
      setMedida((m) => (ancho <= 0 || (m && m.ancho === ancho && m.alto === alto) ? m : { ancho, alto }));
    };
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const porId = useMemo(() => new Map(fotos.map((f) => [f.id, f])), [fotos]);
  const filas = useMemo(() => (medida ? filasJustificadas(fotos, medida.ancho, medida.alto, SEPARACION_JUSTIFICADA) : null), [fotos, medida]);

  return (
    <div ref={caja} className="w-full" onContextMenu={sinMenu} data-grilla="JUSTIFICADA">
      {filas ? (
        <div className="flex flex-col" style={{ gap: SEPARACION_JUSTIFICADA }}>
          {filas.map((fila) => (
            <ul key={fila[0]!.id} className="flex overflow-hidden" style={{ gap: SEPARACION_JUSTIFICADA }}>
              {fila.map((c) => {
                const f = porId.get(c.id);
                return f ? <Celda key={c.id} {...propsDeCelda(f, p)} className="shrink-0" ancho={c.ancho} alto={c.alto} /> : null;
              })}
            </ul>
          ))}
        </div>
      ) : (
        // Respaldo sin medir: cada foto crece según su proporción; el hueco final evita estirar la última fila.
        <ul
          className="flex flex-wrap [--alto-fila:140px] after:block after:grow-[999] after:content-[''] lg:[--alto-fila:240px]"
          style={{ gap: SEPARACION_JUSTIFICADA }}
        >
          {fotos.map((f) => (
            <Celda key={f.id} {...propsDeCelda(f, p)} className="h-[var(--alto-fila)]" crecer={proporcion(f)} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** La grilla de fotos: CUADRADA (cuadros iguales recortados) o JUSTIFICADA (filas de igual ancho). El relato vive en relato.tsx. */
export function Grilla({ fotos, estilo = "CUADRADA", ...p }: PropsCeldas & { fotos: FotoPublica[]; estilo?: Exclude<EstiloGrilla, "RELATO"> }) {
  if (estilo === "JUSTIFICADA") return <GrillaJustificada fotos={fotos} {...p} />;
  return (
    <ul className="grid grid-cols-3 gap-1 sm:grid-cols-4 sm:gap-2 md:grid-cols-5 lg:grid-cols-6" onContextMenu={sinMenu} data-grilla="CUADRADA">
      {fotos.map((f) => (
        <Celda key={f.id} {...propsDeCelda(f, p)} />
      ))}
    </ul>
  );
}
