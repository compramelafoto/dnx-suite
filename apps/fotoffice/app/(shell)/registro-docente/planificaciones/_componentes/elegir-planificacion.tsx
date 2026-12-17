"use client";

import { useState } from "react";
import { Boton } from "@/components/docente/boton";
import { Selector } from "@/components/docente/selector";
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
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        correr(() => engancharCursoAction(cursoId, elegida || null));
      }}
    >
      {/* El título «Planificación que sigue el curso» ya lo pone la tarjeta. */}
      <Selector aria-label="Planificación que sigue el curso" value={elegida} onChange={(e) => setElegida(e.target.value)}>
        <option value="">Ninguna</option>
        {parecidas.length && otras.length ? (
          <>
            <optgroup label="De la misma materia y año">{parecidas.map(opcion)}</optgroup>
            <optgroup label="Otras">{otras.map(opcion)}</optgroup>
          </>
        ) : (
          [...parecidas, ...otras].map(opcion)
        )}
      </Selector>
      <Boton type="submit" variante="secundario" disabled={pendiente || elegida === (actual ?? "")}>
        {pendiente ? "Guardando…" : "Usar esta"}
      </Boton>
      <div className="w-full">
        <MensajeError error={error} />
      </div>
    </form>
  );
}
