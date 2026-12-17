"use client";

import { useState } from "react";

/** Código del curso en grande, su QR y el enlace con botón para copiar. */
export function CodigoQr({ codigo, url, qr }: { codigo: string; url: string; qr: string }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(url);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      setCopiado(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-6">
      {/* eslint-disable-next-line @next/next/no-img-element -- es un data URL generado en el servidor */}
      <img src={qr} alt={`QR para unirse al curso con el código ${codigo}`} width={180} height={180} className="rounded border border-[var(--fo-border)] bg-white p-2" />
      <div className="space-y-2">
        <p className="fo-helper">Código del curso</p>
        <p className="font-mono text-4xl font-bold tracking-widest">{codigo}</p>
        <p className="break-all text-sm text-[var(--fo-muted)]">{url}</p>
        <button type="button" onClick={copiar} className="fo-btn fo-btn-secondary">
          {copiado ? "Enlace copiado" : "Copiar enlace"}
        </button>
      </div>
    </div>
  );
}
