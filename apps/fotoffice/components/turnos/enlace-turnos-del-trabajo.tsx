"use client";

import { useState } from "react";

/**
 * Ficha del trabajo: el enlace de Turnos para mandarle al cliente. Lo que reserve por acá queda
 * unido al trabajo y sus tareas «desde la cita» cuentan desde ese día.
 */
export function EnlaceTurnosDelTrabajo({ url, agendada }: { url: string; agendada: string | null }) {
  const [copiado, setCopiado] = useState(false);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(url);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2500);
    } catch {
      // Sin permiso de portapapeles el enlace igual está a la vista para copiarlo a mano.
      setCopiado(false);
    }
  }

  return (
    <section aria-labelledby="turnos-trabajo-titulo" className="fo-card space-y-2 p-4">
      <h2 id="turnos-trabajo-titulo" className="text-sm font-semibold uppercase tracking-wide text-[var(--fo-muted-soft)]">
        Enlace para agendar
      </h2>
      {agendada ? (
        <p className="text-sm text-[var(--fo-text)]">Agendada: <span className="first-letter:uppercase">{agendada}</span>.</p>
      ) : (
        <p className="text-sm text-[var(--fo-muted)]">
          Mandale este enlace al cliente: elige el día y la hora, la cita queda en este trabajo y las tareas se calculan desde esa fecha.
        </p>
      )}
      <p className="break-all rounded-[var(--fo-radius-sm)] bg-[var(--fo-surface-hover)] p-2 text-xs text-[var(--fo-muted)]">{url}</p>
      <button type="button" onClick={copiar} className="fo-btn fo-btn-secondary text-sm">
        {copiado ? "Copiado" : "Copiar enlace"}
      </button>
    </section>
  );
}
