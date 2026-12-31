"use client";

import { useState, useTransition } from "react";

type Resultado = { ok: true } | { ok: false; error: string };

/**
 * Corre una acción del servidor desde un botón: deja el botón deshabilitado mientras espera (así
 * un doble toque no repite la acción) y guarda el error para mostrarlo al lado.
 */
export function useAccion() {
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function correr<R extends Resultado>(fn: () => Promise<R>, alTerminar?: (r: Extract<R, { ok: true }>) => void) {
    setError(null);
    iniciar(async () => {
      try {
        const r = await fn();
        if (r.ok) alTerminar?.(r as Extract<R, { ok: true }>);
        else setError(r.error);
      } catch {
        setError("No hay conexión o el servidor no respondió. Probá de nuevo.");
      }
    });
  }

  return { pendiente, error, setError, correr };
}

export function MensajeError({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="rounded-[var(--doc-radio-campo)] bg-[var(--doc-peligro-suave)] px-3 py-2 text-[13px] text-[var(--doc-peligro)]">
      {error}
    </p>
  ) : null;
}
