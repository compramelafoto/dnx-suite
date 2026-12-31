"use client";

import { useState, type ReactNode } from "react";

type Pestana = "VHS" | "DVD";

const PESTANAS: { clave: Pestana; texto: string }[] = [
  { clave: "VHS", texto: "📼 VHS" },
  { clave: "DVD", texto: "💿 DVD y CD" },
];

/**
 * Las pestañas de la estación. Las dos quedan montadas (la oculta con `hidden`): cambiar de pestaña
 * no corta una grabación ni la subida de un DVD.
 */
export function PestanasGrabar({ vhs, dvd, inicial = "VHS" }: { vhs: ReactNode; dvd: ReactNode; inicial?: Pestana }) {
  const [activa, setActiva] = useState<Pestana>(inicial);
  return (
    <div className="space-y-5">
      <div role="tablist" aria-label="Qué vas a digitalizar" className="flex gap-1 border-b border-[var(--fo-border)]">
        {PESTANAS.map((p) => {
          const elegida = p.clave === activa;
          return (
            <button
              key={p.clave}
              type="button"
              role="tab"
              id={`pestana-${p.clave}`}
              aria-selected={elegida}
              aria-controls={`panel-${p.clave}`}
              onClick={() => setActiva(p.clave)}
              className={`-mb-px rounded-t-[var(--fo-radius-sm)] border px-5 py-2.5 text-sm font-semibold transition-colors ${
                elegida
                  ? "border-[var(--fo-border)] border-b-[var(--fo-surface)] bg-[var(--fo-surface)] text-[var(--fo-text)]"
                  : "border-transparent text-[var(--fo-muted)] hover:text-[var(--fo-text)]"
              }`}
            >
              {p.texto}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id="panel-VHS" aria-labelledby="pestana-VHS" hidden={activa !== "VHS"}>{vhs}</div>
      <div role="tabpanel" id="panel-DVD" aria-labelledby="pestana-DVD" hidden={activa !== "DVD"}>{dvd}</div>
    </div>
  );
}
