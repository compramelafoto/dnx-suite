"use client";

import { useState } from "react";
import type { EstadoAvance } from "@/lib/registro-docente/planificacion";
import { MensajeError, useAccion } from "../../../planificaciones/_componentes/usar-accion";
import { deshacerMarcaAction, marcarClaseAction } from "../avance-actions";

/**
 * Botones para marcar la clase del plan en el día elegido. Mientras se guarda quedan todos
 * deshabilitados, así un doble toque no deja dos marcas iguales.
 */
export function MarcarClase({ cursoId, planClaseId, fecha }: { cursoId: string; planClaseId: string; fecha: string }) {
  const { pendiente, error, correr } = useAccion();
  const [enParte, setEnParte] = useState(false);
  const [nota, setNota] = useState("");

  function marcar(estado: EstadoAvance) {
    correr(
      () => marcarClaseAction({ cursoId, planClaseId, fecha, estado, nota: estado === "PARCIAL" ? nota : null }),
      () => {
        setEnParte(false);
        setNota("");
      },
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pendiente} onClick={() => marcar("COMPLETA")} className="fo-btn fo-btn-primary min-h-11">
          Se dio completa
        </button>
        <button type="button" disabled={pendiente} onClick={() => setEnParte((v) => !v)} aria-expanded={enParte} className="fo-btn fo-btn-secondary min-h-11">
          Se dio en parte
        </button>
        <button type="button" disabled={pendiente} onClick={() => marcar("SALTEADA")} className="fo-btn fo-btn-ghost min-h-11">
          Saltear
        </button>
      </div>
      {enParte ? (
        <div className="space-y-2 rounded border border-[var(--fo-border)] p-3">
          <label htmlFor="nota-parcial" className="block text-sm">
            ¿Qué faltó? <span className="text-[var(--fo-muted)]">(opcional)</span>
          </label>
          <textarea id="nota-parcial" value={nota} maxLength={500} rows={2} onChange={(e) => setNota(e.target.value)} className="fo-input w-full" />
          <p className="text-xs text-[var(--fo-muted)]">La clase sigue apareciendo como próxima hasta que la marques completa o la saltees.</p>
          <button type="button" disabled={pendiente} onClick={() => marcar("PARCIAL")} className="fo-btn fo-btn-primary min-h-11">
            Guardar «se dio en parte»
          </button>
        </div>
      ) : null}
      {pendiente ? <p className="text-sm text-[var(--fo-muted)]">Guardando…</p> : null}
      <MensajeError error={error} />
    </div>
  );
}

export function DeshacerMarca({ cursoId, avanceId }: { cursoId: string; avanceId: string }) {
  const { pendiente, error, correr } = useAccion();
  return (
    <div className="space-y-1">
      <button type="button" disabled={pendiente} onClick={() => correr(() => deshacerMarcaAction(cursoId, avanceId))} className="fo-btn fo-btn-ghost text-xs">
        {pendiente ? "Deshaciendo…" : "Deshacer"}
      </button>
      <MensajeError error={error} />
    </div>
  );
}
