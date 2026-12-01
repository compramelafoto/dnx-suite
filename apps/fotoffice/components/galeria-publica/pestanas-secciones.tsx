"use client";

import { Fragment } from "react";

export type PropsPestanas = {
  /** Sólo las secciones con fotos. Sin secciones no se muestra nada. */
  secciones: readonly { id: string; nombre: string }[];
  /** null = «Todas». */
  activa: string | null;
  onCambiar: (seccionId: string | null) => void;
};

/** Pestañas de secciones: «TODAS · CEREMONIA · FIESTA…». La activa va en el color del texto, subrayada con 1px. */
export function PestanasSecciones({ secciones, activa, onCambiar }: PropsPestanas) {
  if (secciones.length === 0) return null;
  const opciones: { id: string | null; nombre: string }[] = [{ id: null, nombre: "Todas" }, ...secciones];
  return (
    <nav aria-label="Secciones de la galería" className="-mx-3 overflow-x-auto px-3">
      <div className="flex min-w-max items-center gap-3 py-1">
        {opciones.map((o, i) => {
          const esActiva = o.id === activa;
          return (
            <Fragment key={o.id ?? "todas"}>
              {i > 0 ? (
                <span aria-hidden="true" className="text-[var(--gal-muted)]">
                  ·
                </span>
              ) : null}
              <button
                type="button"
                onClick={() => onCambiar(o.id)}
                aria-pressed={esActiva}
                className={`fo-gal-cap py-2 underline-offset-[6px] ${
                  esActiva ? "text-[var(--gal-text)] underline decoration-1" : "text-[var(--gal-muted)] hover:text-[var(--gal-text)]"
                }`}
              >
                {o.nombre}
              </button>
            </Fragment>
          );
        })}
      </div>
    </nav>
  );
}
