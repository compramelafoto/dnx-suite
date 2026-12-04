"use client";

import type { CSSProperties, MouseEvent, SyntheticEvent } from "react";
import { textoCantidades } from "@/lib/galerias/portada-vista";
import type { EstiloPortada } from "@/lib/galerias/presentacion";

/*
 * Las cuatro portadas de la galería del cliente: lo primero que ve al abrir el enlace.
 *   TAPA    foto a pantalla completa con degradado abajo; estudio y fecha, título grande y «VER GALERÍA».
 *   PARTIDA foto a un lado y datos al otro (en el celular, la foto arriba).
 *   MARCO   fondo del tema con la foto enmarcada al centro, como en un libro de arte.
 *   NOCHE   fondo casi negro con la foto atenuada; título abajo a la izquierda.
 * Sin imagen (galería sin fotos, o no se pudo firmar) va una portada sólo de texto, en los colores del tema.
 * TAPA y NOCHE ocupan la pantalla entera y llevan el botón abajo: suman `--gal-barra-alto` (la barra fija de la
 * galería de selección, que la pantalla define; sin barra vale 0) para que el botón no quede debajo de la barra.
 * El título se parte donde haga falta (`overflow-wrap: anywhere`) y se achica con `clamp`.
 */

export type PropsPortada = {
  estilo: EstiloPortada;
  /** Imagen firmada; null = portada sólo de texto. */
  imagenUrl: string | null;
  /** `object-position` del punto de foco (sale de `posicionDeFoco`). */
  foco: string;
  nombreEstudio: string;
  logoUrl: string | null;
  titulo: string;
  /** Rótulo chico de PARTIDA (p. ej. el tipo de evento); si falta, va el nombre del estudio. */
  subtitulo?: string | null;
  fecha: string | null;
  cantidadFotos: number;
  cantidadSecciones: number;
  /** «Ver galería» / «Entrar»: baja hasta las fotos. */
  onEntrar: () => void;
  /** Presentación de diapositivas (NOCHE): el botón aparece sólo si se pasa. */
  onPresentacion?: () => void;
};

const sinMenu = (e: SyntheticEvent) => e.preventDefault();

const TITULO_GRANDE: CSSProperties = { fontSize: "clamp(2.25rem, 7vw, 4.5rem)" };
const TITULO_MEDIO: CSSProperties = { fontSize: "clamp(2rem, 4.5vw, 3.5rem)" };

/** Baja suave hasta el elemento (de golpe si la persona pidió menos movimiento). */
export function irSuaveA(el: HTMLElement | null) {
  if (!el) return;
  const quieto = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: quieto ? "auto" : "smooth", block: "start" });
}

const unir = (...partes: (string | null | undefined)[]) => partes.filter((p) => p && p.trim()).join(" · ");

function Imagen({ url, foco, className = "" }: { url: string; foco: string; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt=""
      draggable={false}
      onContextMenu={sinMenu}
      onDragStart={sinMenu}
      referrerPolicy="no-referrer"
      fetchPriority="high"
      style={{ objectPosition: foco }}
      className={`h-full w-full object-cover select-none [-webkit-touch-callout:none] ${className}`}
    />
  );
}

function Titulo({ texto, estilo, className = "" }: { texto: string; estilo: CSSProperties; className?: string }) {
  return (
    <h1 className={`fo-gal-titulo fo-gal-portada-titulo ${className}`} style={estilo}>
      {texto}
    </h1>
  );
}

function Boton({ texto, onClick, lleno = false }: { texto: string; onClick: () => void; lleno?: boolean }) {
  return (
    <button
      type="button"
      className={`fo-gal-btn ${lleno ? "fo-gal-btn-lleno" : ""}`}
      onClick={(e: MouseEvent<HTMLButtonElement>) => {
        e.preventDefault();
        onClick();
      }}
    >
      {texto}
    </button>
  );
}

function Marca({ nombre, logoUrl }: { nombre: string; logoUrl: string | null }) {
  if (logoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={logoUrl} alt={nombre} draggable={false} referrerPolicy="no-referrer" className="h-10 w-auto max-w-[60vw] object-contain" />
    );
  }
  return nombre ? <p className="fo-gal-cap">{nombre}</p> : null;
}

/** Sin imagen: sólo texto, centrado, en los colores del tema (claro u oscuro). */
function PortadaTexto(p: PropsPortada) {
  const cantidades = textoCantidades(p.cantidadFotos, p.cantidadSecciones);
  return (
    <section aria-label="Portada" className="flex min-h-[70svh] flex-col items-center justify-center px-4 py-16 text-center">
      <div className="fo-gal-portada-entra flex w-full max-w-3xl flex-col items-center gap-5">
        <Marca nombre={p.nombreEstudio} logoUrl={p.logoUrl} />
        <Titulo texto={p.titulo} estilo={TITULO_GRANDE} className="w-full" />
        <span className="fo-gal-portada-linea opacity-60" aria-hidden="true" />
        {p.fecha || cantidades ? <p className="fo-gal-cap opacity-70">{unir(p.fecha, cantidades)}</p> : null}
        <Boton texto="Ver galería" onClick={p.onEntrar} />
      </div>
    </section>
  );
}

function Tapa(p: PropsPortada & { imagenUrl: string }) {
  return (
    <section aria-label="Portada" className="relative h-[100svh] min-h-[26rem] w-full overflow-hidden bg-[#1a1a1a]">
      <Imagen url={p.imagenUrl} foco={p.foco} className="absolute inset-0" />
      <div className="fo-gal-portada-degrade absolute inset-0" aria-hidden="true" />
      <div className="fo-gal-portada-sobre absolute inset-x-0 bottom-0 flex flex-col items-center px-4 pb-[calc(3.5rem_+_var(--gal-barra-alto,0px))] text-center sm:pb-[calc(5rem_+_var(--gal-barra-alto,0px))]">
        <div className="fo-gal-portada-entra flex w-full max-w-4xl flex-col items-center gap-4">
          {unir(p.nombreEstudio, p.fecha) ? <p className="fo-gal-cap opacity-90">{unir(p.nombreEstudio, p.fecha)}</p> : null}
          <Titulo texto={p.titulo} estilo={TITULO_GRANDE} className="w-full" />
          <div className="pt-2">
            <Boton texto="Ver galería" onClick={p.onEntrar} />
          </div>
        </div>
      </div>
    </section>
  );
}

function Partida(p: PropsPortada & { imagenUrl: string }) {
  const cantidades = textoCantidades(p.cantidadFotos, p.cantidadSecciones);
  return (
    <section aria-label="Portada" className="grid w-full md:min-h-[100svh] md:grid-cols-[1.15fr_1fr]">
      <div className="relative h-[max(16rem,calc(60svh_-_var(--gal-barra-alto,0px)))] overflow-hidden md:h-auto">
        <Imagen url={p.imagenUrl} foco={p.foco} className="absolute inset-0" />
      </div>
      <div className="flex min-w-0 flex-col justify-center px-6 py-10 sm:px-10 sm:py-12 md:px-14 md:py-16">
        <div className="fo-gal-portada-entra flex flex-col items-start gap-5">
          <p className="fo-gal-cap opacity-70">{unir(p.subtitulo || p.nombreEstudio, p.fecha)}</p>
          <Titulo texto={p.titulo} estilo={TITULO_MEDIO} className="w-full italic" />
          <span className="fo-gal-portada-linea" aria-hidden="true" />
          {cantidades ? <p className="text-sm opacity-70">{cantidades}</p> : null}
          <Boton texto="Entrar" onClick={p.onEntrar} lleno />
        </div>
      </div>
    </section>
  );
}

function Marco(p: PropsPortada & { imagenUrl: string }) {
  return (
    <section aria-label="Portada" className="flex w-full flex-col items-center px-4 py-12 text-center sm:py-16">
      <div className="fo-gal-portada-entra flex w-full flex-col items-center gap-6 sm:gap-8">
        <Marca nombre={p.nombreEstudio} logoUrl={p.logoUrl} />
        <div className="aspect-[4/3] w-[88%] overflow-hidden md:w-[58%]">
          <Imagen url={p.imagenUrl} foco={p.foco} />
        </div>
        <div className="flex w-full max-w-3xl flex-col items-center gap-3">
          <Titulo texto={p.titulo} estilo={TITULO_MEDIO} className="w-full" />
          {p.fecha ? <p className="fo-gal-cap opacity-70">{p.fecha}</p> : null}
        </div>
        <Boton texto="Ver galería" onClick={p.onEntrar} />
      </div>
    </section>
  );
}

function Noche(p: PropsPortada & { imagenUrl: string }) {
  return (
    <section aria-label="Portada" className="fo-gal-portada-noche relative h-[100svh] min-h-[26rem] w-full overflow-hidden">
      <Imagen url={p.imagenUrl} foco={p.foco} className="absolute inset-0 opacity-[0.55]" />
      <div className="fo-gal-portada-sobre absolute inset-0 flex flex-col justify-between px-5 pt-6 pb-[calc(1.5rem_+_var(--gal-barra-alto,0px))] sm:px-10 sm:pt-10 sm:pb-[calc(2.5rem_+_var(--gal-barra-alto,0px))]">
        {p.nombreEstudio ? <p className="fo-gal-cap opacity-90">{p.nombreEstudio}</p> : <span />}
        <div className="fo-gal-portada-entra flex max-w-4xl flex-col items-start gap-4">
          {p.fecha ? <p className="fo-gal-cap opacity-80">{p.fecha}</p> : null}
          <Titulo texto={p.titulo} estilo={TITULO_GRANDE} className="w-full" />
          <div className="flex flex-wrap gap-3 pt-2">
            {p.onPresentacion ? <Boton texto="▶ Presentación" onClick={p.onPresentacion} /> : null}
            <Boton texto="Ver fotos →" onClick={p.onEntrar} />
          </div>
        </div>
      </div>
    </section>
  );
}

export function Portada(p: PropsPortada) {
  if (!p.imagenUrl) return <PortadaTexto {...p} />;
  const conImagen = { ...p, imagenUrl: p.imagenUrl };
  if (p.estilo === "PARTIDA") return <Partida {...conImagen} />;
  if (p.estilo === "MARCO") return <Marco {...conImagen} />;
  if (p.estilo === "NOCHE") return <Noche {...conImagen} />;
  return <Tapa {...conImagen} />;
}
