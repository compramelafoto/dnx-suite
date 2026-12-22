"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { tomarAction } from "@/app/actions/bandeja";

/**
 * «Tomar» en una fila de Disponibles: la consulta pasa a nombre de quien toca (como venta, con 24 h
 * para escribirle al cliente). Si se adelantó otra persona, el servidor contesta «Ya la tomó <nombre>»
 * y la lista se refresca al rato (para que se alcance a leer) y la fila desaparece.
 */
export function BotonTomarDisponible({ chatId, titulo }: { chatId: string; titulo: string }) {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        className="fo-btn fo-btn-primary px-3 py-1 text-sm"
        disabled={pendiente}
        aria-label={`Tomar la consulta de ${titulo}`}
        onClick={() => {
          setError(null);
          iniciar(async () => {
            const r = await tomarAction(chatId).catch(() => ({ ok: false as const, error: "No se pudo completar la acción. Probá de nuevo." }));
            if (r.ok) router.refresh();
            else {
              setError(r.error);
              // Que se alcance a leer «Ya la tomó …» antes de que la fila desaparezca.
              setTimeout(() => router.refresh(), 2500);
            }
          });
        }}
      >
        {pendiente ? "Tomando…" : "Tomar"}
      </button>
      {error ? (
        <p role="alert" className="text-right text-xs text-[var(--fo-danger)]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
