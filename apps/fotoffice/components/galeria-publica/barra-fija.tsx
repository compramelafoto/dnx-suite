"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import type { FiltroGaleria } from "@/lib/galerias/publico-tipos";

/**
 * Alto de la barra fija, como variable CSS de la pantalla que la tiene: la portada la suma a su margen de abajo
 * para que «Ver galería» no quede tapado en el celular. Arranca con un valor aproximado (lo que se ve antes de que
 * corra el navegador) y la barra lo corrige midiéndose apenas aparece y cada vez que cambia de alto.
 */
export const VAR_ALTO_BARRA = "--gal-barra-alto";
export const ALTO_BARRA_INICIAL = "8rem";
export const estiloPantallaConBarra = { [VAR_ALTO_BARRA]: ALTO_BARRA_INICIAL } as CSSProperties;

export type PropsBarra = {
  filtro: FiltroGaleria;
  onFiltro: (f: FiltroGaleria) => void;
  cantidades: { todas: number; seleccionadas: number; conComentarios: number };
  mostrarComentarios: boolean;
  /** "12" o "12 de 20". */
  contador: string;
  /** "Mínimo 10" / "Máximo 20" / "Entre 10 y 20", o null. */
  requisito: string | null;
  cumpleMinimo: boolean;
  editable: boolean;
  /** Texto de sólo lectura (ya enviada). */
  textoLectura: string | null;
  onEnviar: () => void;
  /** Galería con venta: el carrito en la barra. null si no hay venta. */
  venta?: {
    /** "Sólo venta": no hay «Enviar selección». */
    soloVenta: boolean;
    extras: number;
    /** «3 extra · $ 4.500,00». */
    textoExtras: string;
    onPagar: () => void;
  } | null;
};

/** Barra fija abajo: filtros, contador de elegidas y "Enviar selección" siempre a mano. */
export function BarraFija(p: PropsBarra) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const barra = ref.current;
    const pantalla = barra?.parentElement;
    if (!barra || !pantalla) return;
    const medir = () => pantalla.style.setProperty(VAR_ALTO_BARRA, `${Math.ceil(barra.getBoundingClientRect().height)}px`);
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver(medir);
    obs.observe(barra);
    return () => obs.disconnect();
  }, []);
  const chip = (valor: FiltroGaleria, etiqueta: string, n: number) => (
    <button
      key={valor}
      type="button"
      onClick={() => p.onFiltro(valor)}
      aria-pressed={p.filtro === valor}
      className={`fo-gal-btn fo-gal-btn-chico shrink-0 ${p.filtro === valor ? "fo-gal-btn-lleno" : ""}`}
    >
      {etiqueta} ({n})
    </button>
  );
  return (
    <div ref={ref} className="fo-gal-barra fixed inset-x-0 bottom-0 z-30 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <div className="mx-auto max-w-6xl space-y-2 px-3 py-2">
        <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Filtrar fotos">
          {chip("TODAS", "Todas", p.cantidades.todas)}
          {chip("SELECCIONADAS", "Seleccionadas", p.cantidades.seleccionadas)}
          {p.mostrarComentarios ? chip("CON_COMENTARIOS", "Con comentarios", p.cantidades.conComentarios) : null}
        </div>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 text-sm">
            {p.editable ? (
              <>
                <p className="font-semibold" aria-live="polite">
                  {p.contador} {p.venta?.soloVenta ? "para comprar" : p.contador === "1" ? "seleccionada" : "seleccionadas"}
                </p>
                {p.venta && p.venta.extras > 0 ? <p className="text-xs font-medium">{p.venta.textoExtras}</p> : null}
                {p.requisito ? <p className={`text-xs ${p.cumpleMinimo ? "opacity-70" : "font-medium"}`}>{p.requisito}</p> : null}
              </>
            ) : (
              <p className="opacity-80">{p.textoLectura}</p>
            )}
          </div>
          {p.editable ? (
            <div className="flex shrink-0 gap-2">
              {p.venta && p.venta.extras > 0 ? (
                <button type="button" onClick={p.venta.onPagar} className="fo-gal-btn fo-gal-btn-lleno">
                  Pagar fotos extra
                </button>
              ) : null}
              {!p.venta?.soloVenta ? (
                <button
                  type="button"
                  onClick={p.onEnviar}
                  disabled={p.cantidades.seleccionadas === 0}
                  className={p.venta && p.venta.extras > 0 ? "fo-gal-btn" : "fo-gal-btn fo-gal-btn-lleno"}
                >
                  Enviar selección
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
