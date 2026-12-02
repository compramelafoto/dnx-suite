"use client";

import { useEffect, useRef, type RefObject } from "react";
import { esFlecha, primeraVisible, vecinoEnGrilla } from "@/lib/galerias/atajos-grilla";
import { VAR_ALTO_BARRA } from "./barra-fija";

const CELDA = "li[data-foto-id]";
const VER = "button[data-ver]";
/** Los botones de una miniatura en los que la barra espaciadora elige: la foto y el círculo (no «Descargar»). */
const ELIGE_CON_ESPACIO = "[data-ver], [data-elegir]";

/** Si la tecla es de un campo de texto, de un menú o de una ventana abierta (visor, presentación), no es nuestra. */
function esAjena(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return true;
  const destino = e.target as HTMLElement | null;
  if (destino && (destino.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(destino.tagName))) return true;
  return document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
}

/** El alto de la barra fija lo mide la pantalla y lo hereda la grilla (ver `barra-fija.tsx`). */
function altoBarra(raiz: HTMLElement): number {
  const v = parseFloat(getComputedStyle(raiz).getPropertyValue(VAR_ALTO_BARRA));
  return Number.isFinite(v) ? v : 0;
}

/**
 * Atajos de la grilla en la computadora:
 * - ← → ↑ ↓ marcan la foto vecina (si ninguna está marcada, ← o → marcan la primera que se ve);
 * - la barra espaciadora elige o quita la foto marcada (si la galería deja elegir; con el foco en «Descargar», descarga);
 * - Enter la abre en grande (es el botón de la miniatura, no hace falta nada).
 * La foto marcada es la que tiene el foco: se ve con el marco de `.fo-gal-ver:focus-visible`.
 */
export function useAtajosGrilla(contenedor: RefObject<HTMLElement | null>, editable: boolean, onAlternar: (id: string) => void) {
  const espacioTomado = useRef(false);
  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      const raiz = contenedor.current;
      if (!raiz || esAjena(e)) return;
      const foco = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const activa = foco?.closest(CELDA) ?? null;
      const actual = activa && raiz.contains(activa) ? (activa as HTMLElement) : null;

      if (e.key === " " || e.key === "Spacebar") {
        // Sin foto marcada, o en una galería donde no se elige (entrega), la barra hace lo de siempre.
        if (!actual || !editable || !foco?.matches(ELIGE_CON_ESPACIO)) return;
        e.preventDefault();
        espacioTomado.current = true; // Que no se active además el botón con foco (abriría el visor o elegiría dos veces).
        if (!e.repeat && actual.dataset.fotoId) onAlternar(actual.dataset.fotoId);
        return;
      }
      if (!esFlecha(e.key)) return;

      const celdas = Array.from(raiz.querySelectorAll<HTMLElement>(CELDA));
      const rects = celdas.map((c) => c.getBoundingClientRect());
      let destino: number | null;
      if (actual) destino = vecinoEnGrilla(rects, celdas.indexOf(actual), e.key);
      else if (foco && foco !== document.body && !raiz.contains(foco)) return; // Las flechas de otro control son suyas.
      else if (e.key === "ArrowLeft" || e.key === "ArrowRight") destino = primeraVisible(rects, window.innerHeight - altoBarra(raiz));
      else return; // ↑ ↓ sin foto marcada: la página se desplaza como siempre.
      if (destino === null) {
        if (actual) e.preventDefault(); // En el borde no se mueve nada, tampoco la página.
        return;
      }
      e.preventDefault();
      const celda = celdas[destino];
      celda.querySelector<HTMLElement>(VER)?.focus({ preventScroll: true });
      celda.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    // Firefox activa el botón con foco al soltar la barra aunque se haya cancelado al apretarla.
    function soltar(e: KeyboardEvent) {
      if ((e.key === " " || e.key === "Spacebar") && espacioTomado.current) {
        espacioTomado.current = false;
        e.preventDefault();
      }
    }
    window.addEventListener("keydown", tecla);
    window.addEventListener("keyup", soltar);
    return () => {
      window.removeEventListener("keydown", tecla);
      window.removeEventListener("keyup", soltar);
    };
  }, [contenedor, editable, onAlternar]);
}
