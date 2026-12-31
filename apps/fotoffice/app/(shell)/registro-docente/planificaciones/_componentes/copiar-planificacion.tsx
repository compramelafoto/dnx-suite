"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Copy } from "lucide-react";
import { Boton } from "@/components/docente/boton";
import { AYUDA_CAMPO, CAMPO, ETIQUETA_CAMPO } from "../../_componentes/campos";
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
      <Boton variante="secundario" icono={Copy} onClick={() => setAbierto(true)}>
        Hacer una copia
      </Boton>
    );
  }
  return (
    <form
      className="flex w-[min(100%,34rem)] flex-wrap items-end gap-2 rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] p-3"
      onSubmit={(e) => {
        e.preventDefault();
        correr(() => copiarPlanificacionAction(pid, nuevo), (r) => router.push(`/registro-docente/planificaciones/${r.id}`));
      }}
    >
      <label className="min-w-0 flex-1 basis-56">
        <span className={ETIQUETA_CAMPO}>Título de la copia</span>
        <input required maxLength={120} value={nuevo} onChange={(e) => setNuevo(e.target.value)} className={CAMPO} />
      </label>
      <Boton type="submit" variante="primario" icono={Copy} disabled={pendiente}>
        {pendiente ? "Copiando…" : "Copiar"}
      </Boton>
      <Boton variante="secundario" disabled={pendiente} onClick={() => setAbierto(false)}>
        Cancelar
      </Boton>
      <p className={`w-full ${AYUDA_CAMPO}`}>Se copian las unidades, las clases, el material (los archivos se duplican), las tareas y tus notas. Los cursos no.</p>
      <div className="w-full">
        <MensajeError error={error} />
      </div>
    </form>
  );
}
