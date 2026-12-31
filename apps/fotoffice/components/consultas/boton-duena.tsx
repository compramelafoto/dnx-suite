"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { soltarConsultaAction, tomarConsultaAction } from "@/app/(shell)/consultas/disponibles/acciones";

/** «Me la quedo» (Disponibles) y «Soltar» (ficha). El permiso lo decide la acción en el servidor. */
export function BotonDuena({ leadId, accion }: { leadId: string; accion: "tomar" | "soltar" }) {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function hacer() {
    setError(null);
    iniciar(async () => {
      try {
        const r = await (accion === "tomar" ? tomarConsultaAction(leadId) : soltarConsultaAction(leadId));
        if (!r.ok) setError(r.error);
        router.refresh();
      } catch {
        setError("No se pudo guardar el cambio. Probá de nuevo.");
      }
    });
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={hacer}
        disabled={pendiente}
        className={`fo-btn text-sm ${accion === "tomar" ? "fo-btn-primary" : "fo-btn-secondary"}`}
      >
        {accion === "tomar" ? "Me la quedo" : "Soltar"}
      </button>
      {error ? (
        <span role="alert" className="text-sm text-[var(--fo-danger)]">
          {error}
        </span>
      ) : null}
    </span>
  );
}
