"use client";

import { useState } from "react";

const ERROR_RED = "No pudimos armar el cuadernillo. Probá de nuevo en un rato.";

/**
 * Descarga del cuadernillo en PDF. Pide el enlace firmado a la ruta (`?formato=json`) y, si sale bien,
 * navega a él; si no, muestra el motivo acá mismo en vez de dejar una página de texto suelta.
 */
export function BotonCuadernillo({ href, texto, className = "fo-btn fo-btn-secondary text-sm" }: { href: string; texto: string; className?: string }) {
  const [armando, setArmando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function descargar() {
    setArmando(true);
    setError(null);
    try {
      const res = await fetch(`${href}${href.includes("?") ? "&" : "?"}formato=json`, { cache: "no-store" });
      const datos = (await res.json()) as { ok: boolean; url?: string; error?: string };
      if (datos.ok && datos.url) {
        window.location.assign(datos.url);
      } else {
        setError(datos.error || ERROR_RED);
      }
    } catch {
      setError(ERROR_RED);
    } finally {
      setArmando(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button type="button" className={className} disabled={armando} onClick={descargar}>
        {armando ? "Armando el cuadernillo…" : texto}
      </button>
      {error ? (
        <span role="alert" className="text-xs text-[var(--fo-danger)]">
          {error}
        </span>
      ) : null}
    </span>
  );
}
