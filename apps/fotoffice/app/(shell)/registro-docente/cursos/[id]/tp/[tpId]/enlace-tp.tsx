"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Boton } from "@/components/docente/boton";
import { useAviso } from "@/components/docente/aviso";

/** Enlace del TP para los estudiantes, con botón para copiarlo, y su QR. */
export function EnlaceTp({ url, qr, titulo }: { url: string; qr: string; titulo: string }) {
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
      <img src={qr} alt={`QR para entrar al TP «${titulo}»`} width={180} height={180} className="size-[180px] max-w-full rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] p-2" />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-xs font-semibold text-[var(--doc-texto-2)]">Enlace para los estudiantes</p>
        <p className="break-all font-mono text-[13px] text-[var(--doc-texto)]">{url}</p>
        <Boton variante="secundario" icono={copiado ? Check : Copy} onClick={copiar}>
          {copiado ? "Enlace copiado" : "Copiar"}
        </Boton>
        <p className="text-xs text-[var(--doc-texto-2)]">Pasalo por el grupo del curso o proyectá el QR en el aula.</p>
      </div>
    </div>
  );
}
