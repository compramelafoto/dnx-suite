"use client";

import { useRouter } from "next/navigation";
import { borrarPlanificacionAction } from "../planificacion-actions";
import { BotonBorrar } from "./boton-borrar";
import { MensajeError, useAccion } from "./usar-accion";

export function BorrarPlanificacion({ pid, cursos }: { pid: string; cursos: number }) {
  const router = useRouter();
  const { pendiente, error, correr } = useAccion();
  const aviso = cursos ? ` ${cursos === 1 ? "El curso que la usa queda" : `Los ${cursos} cursos que la usan quedan`} sin planificación.` : "";
  return (
    <div className="space-y-2">
      <BotonBorrar
        etiqueta="Borrar la planificación"
        className="fo-btn fo-btn-danger-outline text-sm"
        pregunta={`Se borran todas sus unidades, clases y material.${aviso} Lo que ya quedó en el libro de temas no se toca. Si publicaste versiones, siguen en la biblioteca: las podés retirar desde «Mis versiones publicadas», en la Biblioteca. ¿Borrarla?`}
        pendiente={pendiente}
        onConfirmar={() => correr(() => borrarPlanificacionAction(pid), () => router.push("/registro-docente/planificaciones"))}
      />
      <MensajeError error={error} />
    </div>
  );
}
