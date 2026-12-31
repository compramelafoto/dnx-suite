"use client";

import { useState } from "react";
import { Boton } from "@/components/docente";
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
        <Boton variante="primario" disabled={pendiente} onClick={() => marcar("COMPLETA")} className="min-h-11">
          Se dio completa
        </Boton>
        <Boton variante="secundario" disabled={pendiente} onClick={() => setEnParte((v) => !v)} aria-expanded={enParte} className="min-h-11">
          Se dio en parte
        </Boton>
        <Boton variante="secundario" disabled={pendiente} onClick={() => marcar("SALTEADA")} className="min-h-11">
          Saltear
        </Boton>
      </div>
      {enParte ? (
        <div className="space-y-2 rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] p-3">
          <label htmlFor="nota-parcial" className="block text-sm text-[var(--doc-texto)]">
            ¿Qué faltó? <span className="text-[var(--doc-texto-2)]">(opcional)</span>
          </label>
          <textarea id="nota-parcial" value={nota} maxLength={500} rows={2} onChange={(e) => setNota(e.target.value)} className="w-full rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde-campo)] bg-[var(--doc-superficie)] px-3 py-2 text-[var(--doc-texto)]" />
          <p className="text-xs text-[var(--doc-texto-2)]">La clase sigue apareciendo como próxima hasta que la marques completa o la saltees.</p>
          <Boton variante="primario" disabled={pendiente} onClick={() => marcar("PARCIAL")} className="min-h-11">
            Guardar «se dio en parte»
          </Boton>
        </div>
      ) : null}
      {pendiente ? <p className="text-sm text-[var(--doc-texto-2)]">Guardando…</p> : null}
      <MensajeError error={error} />
    </div>
  );
}

export function DeshacerMarca({ cursoId, avanceId }: { cursoId: string; avanceId: string }) {
  const { pendiente, error, correr } = useAccion();
  return (
    <div className="space-y-1">
      <Boton variante="secundario" disabled={pendiente} onClick={() => correr(() => deshacerMarcaAction(cursoId, avanceId))}>
        {pendiente ? "Deshaciendo…" : "Deshacer"}
      </Boton>
      <MensajeError error={error} />
    </div>
  );
}
