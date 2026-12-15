"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { copiarPlanificacionAction } from "../planificacion-actions";
import { MensajeError, useAccion } from "./usar-accion";

/**
 * «Hacer una copia»: pide el título de la copia y la abre. La copia es independiente (con sus
 * notas y archivos propios) y no lleva cursos ni avance.
 */
export function CopiarPlanificacion({ pid, titulo }: { pid: string; titulo: string }) {
  const router = useRouter();
  const { pendiente, error, correr } = useAccion();
  const [abierto, setAbierto] = useState(false);
  const [nuevo, setNuevo] = useState(`Copia de ${titulo}`);

  if (!abierto) {
    return (
      <button type="button" className="fo-btn fo-btn-secondary text-sm" onClick={() => setAbierto(true)}>
        Hacer una copia
      </button>
    );
  }
  return (
    <form
      className="flex w-full flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        correr(() => copiarPlanificacionAction(pid, nuevo), (r) => router.push(`/registro-docente/planificaciones/${r.id}`));
      }}
    >
      <label className="min-w-[14rem] flex-1">
        <span className="fo-label">Título de la copia</span>
        <input required maxLength={120} value={nuevo} onChange={(e) => setNuevo(e.target.value)} className="fo-input w-full" />
      </label>
      <button className="fo-btn fo-btn-primary text-sm" disabled={pendiente}>
        {pendiente ? "Copiando…" : "Copiar"}
      </button>
      <button type="button" className="fo-btn fo-btn-ghost text-sm" disabled={pendiente} onClick={() => setAbierto(false)}>
        Cancelar
      </button>
      <p className="fo-helper w-full">Se copian las unidades, las clases, el material (los archivos se duplican), las tareas y tus notas. Los cursos no.</p>
      <div className="w-full">
        <MensajeError error={error} />
      </div>
    </form>
  );
}
