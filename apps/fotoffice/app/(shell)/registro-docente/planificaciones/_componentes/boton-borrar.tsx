"use client";

import { useState } from "react";

/**
 * Botón de borrar con confirmación en la misma pantalla (sin `window.confirm`): el primer toque
 * muestra qué se va a borrar y recién el segundo borra.
 */
export function BotonBorrar({
  etiqueta = "Borrar",
  pregunta,
  onConfirmar,
  pendiente,
  className = "fo-btn fo-btn-ghost text-xs text-[var(--fo-danger)]",
}: {
  etiqueta?: string;
  pregunta: string;
  onConfirmar: () => void;
  pendiente?: boolean;
  className?: string;
}) {
  const [abierto, setAbierto] = useState(false);
  if (!abierto) {
    return (
      <button type="button" className={className} disabled={pendiente} onClick={() => setAbierto(true)}>
        {etiqueta}
      </button>
    );
  }
  return (
    <span role="alertdialog" aria-label={pregunta} className="inline-flex flex-wrap items-center gap-2 rounded border border-[var(--fo-danger)] px-2 py-1 text-sm">
      <span>{pregunta}</span>
      <button
        type="button"
        className="fo-btn fo-btn-danger text-xs"
        disabled={pendiente}
        onClick={() => {
          onConfirmar();
          setAbierto(false);
        }}
      >
        Sí, borrar
      </button>
      <button type="button" className="fo-btn fo-btn-ghost text-xs" disabled={pendiente} onClick={() => setAbierto(false)}>
        Cancelar
      </button>
    </span>
  );
}
