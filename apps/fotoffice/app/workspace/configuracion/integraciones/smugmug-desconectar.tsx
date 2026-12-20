"use client";

import { useState } from "react";
import { desconectarSmugmugAction } from "./actions";

/**
 * Desconectar SmugMug pide confirmación y dice qué deja de pasar: los álbumes de las coberturas
 * nuevas dejan de crearse solos, pero nada de lo que ya está en SmugMug se toca.
 */
export function DesconectarSmugmug() {
  const [confirmando, setConfirmando] = useState(false);

  if (!confirmando) {
    return (
      <button
        type="button"
        onClick={() => setConfirmando(true)}
        className="text-xs font-medium text-[var(--fo-danger)] underline underline-offset-4"
      >
        Desconectar
      </button>
    );
  }

  return (
    <form action={desconectarSmugmugAction} className="flex flex-col items-end gap-2">
      <p className="max-w-xs text-right text-xs leading-relaxed text-[var(--fo-danger)]">
        Al desconectar SmugMug, los álbumes de las coberturas nuevas dejan de crearse solos y las
        galerías dejan de mostrarse acá adentro. Lo que ya está en SmugMug no se borra.
      </p>
      <div className="flex items-center gap-3">
        <button type="submit" className="fo-btn fo-btn-primary inline-flex text-xs">
          Sí, desconectar
        </button>
        <button
          type="button"
          onClick={() => setConfirmando(false)}
          className="text-xs text-[var(--fo-muted)] underline underline-offset-4"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
