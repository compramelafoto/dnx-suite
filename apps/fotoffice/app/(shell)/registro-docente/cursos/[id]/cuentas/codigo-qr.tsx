"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Boton } from "@/components/docente/boton";
import { useAviso } from "@/components/docente/aviso";

/** Código del curso en grande, su QR y el enlace con botón para copiar. */
export function CodigoQr({ codigo, url, qr }: { codigo: string; url: string; qr: string }) {
  const [copiado, setCopiado] = useState(false);
  const { mostrar } = useAviso();
  async function copiar() {
    try {
      await navigator.clipboard.writeText(url);
      setCopiado(true);
      mostrar("Enlace copiado");
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      setCopiado(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-6">
      {/* eslint-disable-next-line @next/next/no-img-element -- es un data URL generado en el servidor */}
      <img src={qr} alt={`QR para unirse al curso con el código ${codigo}`} width={180} height={180} className="size-[180px] max-w-full rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] p-2" />
      <div className="min-w-0 space-y-2">
        <p className="text-xs font-semibold text-[var(--doc-texto-2)]">Código del curso</p>
        <p className="font-mono text-4xl font-bold tracking-widest text-[var(--doc-texto)]">{codigo}</p>
        <p className="break-all text-[13px] text-[var(--doc-texto-2)]">{url}</p>
        <Boton variante="secundario" icono={copiado ? Check : Copy} onClick={copiar}>
          {copiado ? "Enlace copiado" : "Copiar enlace"}
        </Boton>
      </div>
    </div>
  );
}
