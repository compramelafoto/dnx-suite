"use client";

import { useState } from "react";

/** Enlace del TP para los estudiantes, con botón para copiarlo, y su QR. */
export function EnlaceTp({ url, qr, titulo }: { url: string; qr: string; titulo: string }) {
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
      <img src={qr} alt={`QR para entrar al TP «${titulo}»`} width={180} height={180} className="rounded border border-[var(--fo-border)] bg-white p-2" />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="fo-helper">Enlace para los estudiantes</p>
        <p className="break-all font-mono text-sm">{url}</p>
        <button type="button" onClick={copiar} className="fo-btn fo-btn-secondary">
          {copiado ? "Enlace copiado" : "Copiar"}
        </button>
        <p className="fo-helper">Pasalo por el grupo del curso o proyectá el QR en el aula.</p>
      </div>
    </div>
  );
}
