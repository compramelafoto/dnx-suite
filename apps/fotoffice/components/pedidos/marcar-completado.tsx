"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cambiarEstadoPedidoAction } from "@/app/actions/pedidos";

/** El botón «Marcar completado» del resumen, cuando el pedido está cobrado y entregado. */
export function MarcarCompletado({ pedidoId }: { pedidoId: string }) {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col items-end gap-1">
      <button
        type="button"
        className="fo-btn fo-btn-primary text-sm"
        disabled={pendiente}
        onClick={() => {
          setError(null);
          iniciar(async () => {
            const r = await cambiarEstadoPedidoAction({ pedidoId, estado: "COMPLETADO" }).catch(() => ({
              ok: false as const,
              error: "No pudimos conectar con el servidor. Probá de nuevo.",
            }));
            if (r.ok) router.refresh();
            else setError(r.error);
          });
        }}
      >
        {pendiente ? "Guardando…" : "Marcar completado"}
      </button>
      {error ? (
        <span role="alert" className="text-xs text-[var(--fo-danger)]">
          {error}
        </span>
      ) : null}
    </span>
  );
}
