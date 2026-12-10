"use client";

import { useEffect } from "react";
import type { FotoDeAlbum } from "@/lib/smugmug/album";

/**
 * Una foto en grande, con flechas y el botón de descargar.
 *
 * Se ve el tamaño de vista (X2Large), no el original: alcanza para mirar en cualquier pantalla y
 * no hace esperar a nadie. El original, cuando corresponde, sale por el botón de descargar.
 *
 * **El teclado funciona**: flechas para moverse y Escape para cerrar. Quien revisa 200 fotos no
 * tiene por qué hacerlo con el mouse.
 */
export function VisorDeGaleria({
  foto,
  posicion,
  total,
  puedeDescargar,
  urlDeDescarga,
  onCerrar,
  onAnterior,
  onSiguiente,
}: {
  foto: FotoDeAlbum;
  posicion: number;
  total: number;
  puedeDescargar: boolean;
  urlDeDescarga?: string;
  onCerrar: () => void;
  onAnterior?: () => void;
  onSiguiente?: () => void;
}) {
  useEffect(() => {
    function alTeclado(e: KeyboardEvent) {
      if (e.key === "Escape") onCerrar();
      if (e.key === "ArrowLeft") onAnterior?.();
      if (e.key === "ArrowRight") onSiguiente?.();
    }
    window.addEventListener("keydown", alTeclado);
    return () => window.removeEventListener("keydown", alTeclado);
  }, [onCerrar, onAnterior, onSiguiente]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={foto.titulo ?? `Foto ${posicion} de ${total}`}
      className="fixed inset-0 z-50 flex flex-col bg-black/90 p-4"
    >
      <div className="flex items-center justify-between gap-3 text-sm text-white">
        <span>
          {foto.titulo ? `${foto.titulo} — ` : ""}
          {posicion} de {total}
        </span>
        <button type="button" onClick={onCerrar} className="min-h-11 px-3 underline">
          Cerrar
        </button>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center gap-2">
        <button
          type="button"
          onClick={onAnterior}
          disabled={!onAnterior}
          aria-label="Foto anterior"
          className="min-h-11 min-w-11 text-2xl text-white disabled:opacity-30"
        >
          ‹
        </button>
        <img
          src={foto.vista}
          alt={foto.titulo ?? ""}
          className="max-h-full max-w-full object-contain"
        />
        <button
          type="button"
          onClick={onSiguiente}
          disabled={!onSiguiente}
          aria-label="Foto siguiente"
          className="min-h-11 min-w-11 text-2xl text-white disabled:opacity-30"
        >
          ›
        </button>
      </div>

      {puedeDescargar && urlDeDescarga ? (
        <div className="pt-3 text-center">
          <a href={urlDeDescarga} className="fo-btn fo-btn-primary min-h-11 text-sm">
            Descargar esta foto
          </a>
        </div>
      ) : null}
    </div>
  );
}
