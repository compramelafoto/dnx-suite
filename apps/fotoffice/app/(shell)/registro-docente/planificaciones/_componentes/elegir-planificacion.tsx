"use client";

import { useState } from "react";
import { engancharCursoAction } from "../planificacion-actions";
import { MensajeError, useAccion } from "./usar-accion";

export type OpcionPlan = { id: string; titulo: string; detalle: string };

/**
 * Qué planificación sigue el curso. `parecidas` (misma materia y año que el curso) van primero;
 * el resto, abajo. Cambiarla no borra el avance ya marcado ni el libro de temas.
 */
export function ElegirPlanificacion({
  cursoId,
  actual,
  parecidas,
  otras,
}: {
  cursoId: string;
  actual: string | null;
  parecidas: OpcionPlan[];
  otras: OpcionPlan[];
}) {
  const { pendiente, error, correr } = useAccion();
  const [elegida, setElegida] = useState(actual ?? "");
  const opcion = (p: OpcionPlan) => (
    <option key={p.id} value={p.id}>
      {p.titulo}
      {p.detalle ? ` (${p.detalle})` : ""}
    </option>
  );
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        correr(() => engancharCursoAction(cursoId, elegida || null));
      }}
    >
      <label className="min-w-[16rem] flex-1">
        <span className="fo-label">Planificación que sigue el curso</span>
        <select value={elegida} onChange={(e) => setElegida(e.target.value)} className="fo-input w-full">
          <option value="">Ninguna</option>
          {parecidas.length && otras.length ? (
            <>
              <optgroup label="De la misma materia y año">{parecidas.map(opcion)}</optgroup>
              <optgroup label="Otras">{otras.map(opcion)}</optgroup>
            </>
          ) : (
            [...parecidas, ...otras].map(opcion)
          )}
        </select>
      </label>
      <button className="fo-btn fo-btn-secondary text-sm" disabled={pendiente || elegida === (actual ?? "")}>
        {pendiente ? "Guardando…" : "Usar esta"}
      </button>
      <div className="w-full">
        <MensajeError error={error} />
      </div>
    </form>
  );
}
