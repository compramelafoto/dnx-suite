"use client";

import { useEffect, useId, useRef, useState } from "react";
import { MoreHorizontal, type LucideIcon } from "lucide-react";
import { BotonIcono } from "./boton-icono";

type Item = { texto: string; icono?: LucideIcon; peligro?: boolean; onClick: () => void };

/** Botón ⋯ con una lista desplegable. Se cierra con Escape, con un clic afuera o al elegir. */
export function MenuAcciones({ etiqueta = "Más acciones", items }: { etiqueta?: string; items: Item[] }) {
  const [abierto, setAbierto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const idLista = useId();

  useEffect(() => {
    if (!abierto) return;
    const alClicAfuera = (e: MouseEvent) => {
      if (raiz.current && !raiz.current.contains(e.target as Node)) setAbierto(false);
    };
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setAbierto(false);
      raiz.current?.querySelector<HTMLButtonElement>("button")?.focus();
    };
    document.addEventListener("mousedown", alClicAfuera);
    document.addEventListener("keydown", alTeclear);
    return () => {
      document.removeEventListener("mousedown", alClicAfuera);
      document.removeEventListener("keydown", alTeclear);
    };
  }, [abierto]);

  return (
    <div ref={raiz} className="relative inline-block">
      <BotonIcono
        icono={MoreHorizontal}
        etiqueta={etiqueta}
        aria-haspopup="menu"
        aria-expanded={abierto}
        aria-controls={abierto ? idLista : undefined}
        onClick={() => setAbierto((v) => !v)}
      />
      {abierto ? (
        <ul
          id={idLista}
          role="menu"
          className="absolute right-0 z-20 mt-1 min-w-44 rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] p-1 shadow-[var(--doc-sombra-dialogo)]"
        >
          {items.map(({ texto, icono: Icono, peligro, onClick }) => (
            <li key={texto} role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setAbierto(false);
                  onClick();
                }}
                className={`flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[13px] font-medium transition-colors duration-200 hover:bg-[var(--doc-barra)] motion-reduce:transition-none sm:min-h-8 ${
                  peligro ? "text-[var(--doc-peligro)]" : "text-[var(--doc-texto-boton)]"
                }`}
              >
                {Icono ? <Icono aria-hidden className="size-4 shrink-0" /> : null}
                {texto}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
