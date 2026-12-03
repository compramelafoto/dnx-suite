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
  const [pendiente, empezar] = useTransition();

  function copiar() {
    empezar(async () => {
      const r =
        props.tipo === "GALERIA"
          ? await enlaceDeClienteGaleriaAction(props.galeriaClienteId).catch(() => ({ ok: false as const, error: "No pudimos conectarnos." }))
          : await enlaceDeCarpetaAction(props.proyectoId, "CLIENTE").catch(() => ({ ok: false as const, error: "No pudimos conectarnos." }));
      if (!r.ok) return setEstado({ ok: false, texto: r.error });
      try {
        await navigator.clipboard.writeText(r.url);
        setEstado({ ok: true, texto: "Copiado" });
      } catch {
        setEstado({ ok: false, texto: "No se pudo copiar" });
      }
    });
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
