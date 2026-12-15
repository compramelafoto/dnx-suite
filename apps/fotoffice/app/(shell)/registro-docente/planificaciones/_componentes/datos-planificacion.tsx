"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { NIVELES, type NivelEducativo } from "@/lib/registro-docente/planificacion";
import { crearPlanificacionAction, editarPlanificacionAction } from "../planificacion-actions";
import { MensajeError, useAccion } from "./usar-accion";

export const NOMBRE_NIVEL: Record<NivelEducativo, string> = {
  PRIMARIO: "Primario",
  SECUNDARIO: "Secundario",
  TERCIARIO: "Terciario",
};

export type Datos = { titulo: string; materia: string; anio: string; nivel: NivelEducativo; descripcion: string | null };

const VACIA: Datos = { titulo: "", materia: "", anio: "", nivel: "SECUNDARIO", descripcion: null };

/** Título, materia, año, nivel y descripción. Sin `pid` crea una planificación nueva y la abre. */
export function DatosPlanificacion({ pid, inicial = VACIA }: { pid?: string; inicial?: Datos }) {
  const router = useRouter();
  const { pendiente, error, correr } = useAccion();
  const [d, setD] = useState<Datos>(inicial);
  const [guardado, setGuardado] = useState(false);
  const cambiar = (campo: keyof Datos, valor: string) => {
    setGuardado(false);
    setD((x) => ({ ...x, [campo]: valor }));
  };

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (pid) correr(() => editarPlanificacionAction(pid, d), () => setGuardado(true));
    else correr(() => crearPlanificacionAction(d), (r) => router.push(`/registro-docente/planificaciones/${r.id}`));
  }

  return (
    <form onSubmit={enviar} className="grid gap-3 md:grid-cols-4">
      <label className="md:col-span-4">
        <span className="fo-label">Título</span>
        <input
          required
          maxLength={120}
          value={d.titulo}
          onChange={(e) => cambiar("titulo", e.target.value)}
          placeholder="Historia 4° — 2027"
          className="fo-input w-full"
        />
      </label>
      <label className="md:col-span-2">
        <span className="fo-label">Materia</span>
        <input maxLength={80} value={d.materia} onChange={(e) => cambiar("materia", e.target.value)} placeholder="Historia" className="fo-input w-full" />
      </label>
      <label>
        <span className="fo-label">Año</span>
        <input maxLength={20} value={d.anio} onChange={(e) => cambiar("anio", e.target.value)} placeholder="4°" className="fo-input w-full" />
      </label>
      <label>
        <span className="fo-label">Nivel</span>
        <select value={d.nivel} onChange={(e) => cambiar("nivel", e.target.value)} className="fo-input w-full">
          {NIVELES.map((n) => (
            <option key={n} value={n}>
              {NOMBRE_NIVEL[n]}
            </option>
          ))}
        </select>
      </label>
      <label className="md:col-span-4">
        <span className="fo-label">Descripción (opcional)</span>
        <textarea
          rows={2}
          maxLength={2000}
          value={d.descripcion ?? ""}
          onChange={(e) => cambiar("descripcion", e.target.value)}
          placeholder="Para qué curso es, enfoque, bibliografía general…"
          className="fo-input w-full"
        />
      </label>
      <div className="flex flex-wrap items-center gap-3 md:col-span-4">
        <button className="fo-btn fo-btn-primary text-sm" disabled={pendiente}>
          {pendiente ? "Guardando…" : pid ? "Guardar datos" : "Crear planificación"}
        </button>
        {guardado ? <span className="text-sm text-[var(--fo-success)]">Guardado.</span> : null}
      </div>
      <div className="md:col-span-4">
        <MensajeError error={error} />
      </div>
    </form>
  );
}
