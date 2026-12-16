"use client";

import { useState } from "react";
import type { TpModelo } from "@/lib/registro-docente/planificacion";
import { guardarClaseAction } from "../planificacion-actions";
import { MensajeError, useAccion } from "./usar-accion";

const MAX_CONSIGNAS = 10;

type Consigna = { texto: string; peso: string };
export type ClaseEditable = { id: string; unidadId: string; titulo: string; temas: string; tarea: string | null; tpModelo: TpModelo | null; notasPrivadas: string | null };

function pesoEntero(v: string): number {
  const n = Number(v);
  return Number.isInteger(n) ? n : NaN;
}

/** Temas, tarea, TP modelo (con la suma de los pesos en vivo) y notas privadas de una clase. */
export function EditorClase({ pid, clase, puedeEditar }: { pid: string; clase: ClaseEditable; puedeEditar: boolean }) {
  const { pendiente, error, setError, correr } = useAccion();
  const [titulo, setTitulo] = useState(clase.titulo);
  const [temas, setTemas] = useState(clase.temas);
  const [tarea, setTarea] = useState(clase.tarea ?? "");
  const [notas, setNotas] = useState(clase.notasPrivadas ?? "");
  const [conTp, setConTp] = useState(clase.tpModelo !== null);
  const [tpTitulo, setTpTitulo] = useState(clase.tpModelo?.titulo ?? "");
  const [consignas, setConsignas] = useState<Consigna[]>(
    clase.tpModelo?.consignas.map((c) => ({ texto: c.texto, peso: String(c.peso) })) ?? [{ texto: "", peso: "100" }],
  );
  const [guardado, setGuardado] = useState(false);

  const suma = consignas.reduce((s, c) => s + (Number.isFinite(pesoEntero(c.peso)) ? pesoEntero(c.peso) : 0), 0);
  const marcarCambio = () => setGuardado(false);

  function cambiarConsigna(i: number, campo: keyof Consigna, valor: string) {
    marcarCambio();
    setConsignas((xs) => xs.map((c, k) => (k === i ? { ...c, [campo]: valor } : c)));
  }

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    let tpModelo: TpModelo | null = null;
    if (conTp) {
      if (suma !== 100) {
        setError(`Los pesos del TP tienen que sumar 100 % (ahora suman ${suma} %).`);
        return;
      }
      tpModelo = { titulo: tpTitulo, consignas: consignas.map((c) => ({ texto: c.texto, peso: pesoEntero(c.peso) })) };
    }
    correr(
      () => guardarClaseAction(pid, clase.unidadId, clase.id, { titulo, temas, tarea: tarea || null, tpModelo, notasPrivadas: notas || null }),
      () => setGuardado(true),
    );
  }

  const soloLectura = !puedeEditar;

  return (
    <form onSubmit={enviar} onChange={marcarCambio} className="space-y-4">
      <fieldset disabled={soloLectura} className="fo-card grid gap-3 p-5">
        <label>
          <span className="fo-label">Título</span>
          <input required maxLength={160} value={titulo} onChange={(e) => setTitulo(e.target.value)} className="fo-input w-full" />
        </label>
        <label>
          <span className="fo-label">Temas</span>
          <textarea rows={4} maxLength={8000} value={temas} onChange={(e) => setTemas(e.target.value)} placeholder="Qué se da en esta clase." className="fo-input w-full" />
        </label>
      </fieldset>

      <fieldset disabled={soloLectura} className="fo-card grid gap-3 p-5">
        <legend className="px-1 text-lg font-semibold">Para los alumnos</legend>
        <label>
          <span className="fo-label">Tarea (opcional)</span>
          <textarea rows={3} maxLength={8000} value={tarea} onChange={(e) => setTarea(e.target.value)} className="fo-input w-full" />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={conTp} onChange={(e) => setConTp(e.target.checked)} />
          Esta clase tiene un TP modelo
        </label>
        {conTp ? (
          <div className="grid gap-3 rounded border border-[var(--fo-border)] p-3">
            <label>
              <span className="fo-label">Título del TP</span>
              <input required maxLength={160} value={tpTitulo} onChange={(e) => setTpTitulo(e.target.value)} className="fo-input w-full" />
            </label>
            {consignas.map((c, i) => (
              <div key={i} className="grid gap-2 sm:grid-cols-[1fr_7rem_auto] sm:items-end">
                <label>
                  <span className="fo-label">Consigna {i + 1}</span>
                  <textarea rows={2} required maxLength={4000} value={c.texto} onChange={(e) => cambiarConsigna(i, "texto", e.target.value)} className="fo-input w-full" />
                </label>
                <label>
                  <span className="fo-label">Peso (%)</span>
                  <input
                    type="number"
                    required
                    min={1}
                    max={100}
                    step={1}
                    inputMode="numeric"
                    value={c.peso}
                    onChange={(e) => cambiarConsigna(i, "peso", e.target.value)}
                    className="fo-input w-full"
                  />
                </label>
                <button
                  type="button"
                  className="fo-btn fo-btn-ghost text-xs"
                  disabled={consignas.length === 1}
                  onClick={() => setConsignas((xs) => xs.filter((_, k) => k !== i))}
                >
                  Quitar
                </button>
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                className="fo-btn fo-btn-secondary text-xs"
                disabled={consignas.length >= MAX_CONSIGNAS}
                onClick={() => setConsignas((xs) => [...xs, { texto: "", peso: "" }])}
              >
                Agregar consigna
              </button>
              <p aria-live="polite" className={`text-sm font-medium ${suma === 100 ? "text-[var(--fo-success)]" : "text-[var(--fo-danger)]"}`}>
                Suman {suma} %{suma === 100 ? "" : " (tienen que sumar 100 %)"}
              </p>
            </div>
          </div>
        ) : null}
      </fieldset>

      <fieldset disabled={soloLectura} className="fo-card grid gap-2 border-dashed p-5">
        <label>
          <span className="fo-label">Mis notas (sólo vos las ves)</span>
          <textarea
            rows={3}
            maxLength={8000}
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
            placeholder="Recordatorios para vos: qué funcionó, qué cambiar, qué llevar."
            className="fo-input w-full"
          />
        </label>
        <p className="fo-helper">Sólo vos las ves: no se publican en la biblioteca.</p>
      </fieldset>

      {puedeEditar ? (
        <div className="flex flex-wrap items-center gap-3">
          <button className="fo-btn fo-btn-primary" disabled={pendiente}>
            {pendiente ? "Guardando…" : "Guardar la clase"}
          </button>
          {guardado ? <span className="text-sm text-[var(--fo-success)]">Guardado.</span> : null}
        </div>
      ) : null}
      <MensajeError error={error} />
    </form>
  );
}
