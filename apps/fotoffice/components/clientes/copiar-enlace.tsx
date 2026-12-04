"use client";

import { useState, useTransition } from "react";
import { enlaceDeCarpetaAction } from "@/app/actions/carpetas";
import { enlaceDeClienteGaleriaAction } from "@/app/actions/galerias";

/**
 * «Copiar» un enlace del cliente para pegarlo en WhatsApp. La dirección se pide al tocarlo, con las
 * mismas acciones de la ficha del proyecto y de la galería (sus permisos y su registro). No manda nada.
 */
export function CopiarEnlace(props: { tipo: "GALERIA"; galeriaClienteId: string } | { tipo: "CARPETA"; proyectoId: string }) {
  const [estado, setEstado] = useState<{ ok: boolean; texto: string } | null>(null);
  const [manual, setManual] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();

  function copiar() {
    setManual(null);
    empezar(async () => {
      const r =
        props.tipo === "GALERIA"
          ? await enlaceDeClienteGaleriaAction(props.galeriaClienteId).catch(() => ({ ok: false as const, error: "No pudimos conectarnos." }))
          : await enlaceDeCarpetaAction(props.proyectoId, "CLIENTE").catch(() => ({ ok: false as const, error: "No pudimos conectarnos." }));
      if (!r.ok) return setEstado({ ok: false, texto: r.error });
      try {
        await navigator.clipboard.writeText(r.url);
        setEstado({ ok: true, texto: "Copiado. Mandáselo sólo a esa persona." });
      } catch {
        // Safari pierde el permiso del portapapeles después de esperar al servidor: se muestra para copiarlo a mano.
        setEstado(null);
        setManual(r.url);
      }
    });
  }

  if (manual) {
    return (
      <span className="flex w-full flex-col gap-1 sm:w-80">
        <input className="fo-input w-full text-xs" readOnly value={manual} autoFocus onFocus={(e) => e.currentTarget.select()} aria-label="Enlace para copiar" />
        <span className="text-xs text-[var(--fo-muted)]">Copialo a mano y mandáselo sólo a esa persona.</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" onClick={copiar} disabled={pendiente} className="fo-btn fo-btn-secondary text-xs">
        {pendiente ? "Copiando…" : "Copiar"}
      </button>
      {estado ? (
        <span role="status" className={`text-xs ${estado.ok ? "text-[var(--fo-success)]" : "text-[var(--fo-danger)]"}`}>
          {estado.texto}
        </span>
      ) : null}
    </span>
  );
}
