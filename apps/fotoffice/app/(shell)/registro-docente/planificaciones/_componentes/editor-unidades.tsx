"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  agregarClaseAction,
  borrarClaseAction,
  borrarUnidadAction,
  duplicarClaseAction,
  guardarUnidadAction,
  moverClaseAction,
  moverUnidadAction,
} from "../planificacion-actions";
import { BotonBorrar } from "./boton-borrar";
import { useAvisoAlSalir, useBorrador } from "./autoguardado";
import { Materiales, type MaterialVista } from "./materiales";
import { MensajeError, useAccion } from "./usar-accion";

export type ClaseResumen = { id: string; numero: number; titulo: string; temas: string; materiales: number; tieneTp: boolean; tieneTarea: boolean };
export type UnidadResumen = { id: string; titulo: string; descripcion: string | null; materiales: MaterialVista[]; clases: ClaseResumen[] };

const BTN = "fo-btn fo-btn-ghost text-xs";

/**
 * Unidades y clases de la planificación, numeradas de corrido. Mover arriba/abajo una clase que ya
 * está en el borde de su unidad la pasa al final de la unidad anterior o al principio de la
 * siguiente, así el número sigue la lista tal como se ve.
 */
export function EditorUnidades({ pid, unidades, puedeEditar }: { pid: string; unidades: UnidadResumen[]; puedeEditar: boolean }) {
  return (
    <div className="space-y-4">
      {unidades.map((u, i) => (
        <Unidad key={u.id} pid={pid} unidad={u} indice={i} unidades={unidades} puedeEditar={puedeEditar} />
      ))}
      {puedeEditar ? <AgregarUnidad pid={pid} numero={unidades.length + 1} /> : null}
    </div>
  );
}

function Unidad({
  pid,
  unidad,
  indice,
  unidades,
  puedeEditar,
}: {
  pid: string;
  unidad: UnidadResumen;
  indice: number;
  unidades: UnidadResumen[];
  puedeEditar: boolean;
}) {
  const { pendiente, error, correr } = useAccion();
  const [editando, setEditando] = useState(false);
  const total = unidades.length;

  return (
    <section className="fo-card space-y-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-wide text-[var(--fo-muted)]">Unidad {indice + 1}</p>
          <h2 className="text-lg font-semibold">{unidad.titulo}</h2>
          {unidad.descripcion ? <p className="whitespace-pre-line text-sm text-[var(--fo-muted)]">{unidad.descripcion}</p> : null}
        </div>
        {puedeEditar ? (
          <div className="flex flex-wrap items-center gap-1">
            <button type="button" className={BTN} onClick={() => setEditando((x) => !x)}>
              {editando ? "Cerrar" : "Editar"}
            </button>
            <button
              type="button"
              className={BTN}
              aria-label="Subir la unidad"
              disabled={pendiente || indice === 0}
              onClick={() => correr(() => moverUnidadAction(pid, unidad.id, indice - 1))}
            >
              ↑
            </button>
            <button
              type="button"
              className={BTN}
              aria-label="Bajar la unidad"
              disabled={pendiente || indice === total - 1}
              onClick={() => correr(() => moverUnidadAction(pid, unidad.id, indice + 1))}
            >
              ↓
            </button>
            {total > 1 ? (
              <BotonBorrar
                pregunta={
                  unidad.clases.length
                    ? `Se borra la unidad con sus ${unidad.clases.length} ${unidad.clases.length === 1 ? "clase" : "clases"} y su material. ¿Borrarla?`
                    : "¿Borrar esta unidad?"
                }
                pendiente={pendiente}
                onConfirmar={() => correr(() => borrarUnidadAction(pid, unidad.id))}
              />
            ) : null}
          </div>
        ) : null}
      </div>
      <MensajeError error={error} />

      {editando ? <FormUnidad pid={pid} unidad={unidad} alGuardar={() => setEditando(false)} /> : null}

      {unidad.clases.length ? (
        <ol className="divide-y rounded border border-[var(--fo-border)]">
          {unidad.clases.map((c, j) => (
            <FilaClase key={c.id} pid={pid} clase={c} posicion={j} indiceUnidad={indice} unidades={unidades} puedeEditar={puedeEditar} />
          ))}
        </ol>
      ) : (
        <p className="text-sm text-[var(--fo-muted)]">Esta unidad todavía no tiene clases.</p>
      )}

      {puedeEditar ? <AgregarClase pid={pid} unidadId={unidad.id} /> : null}

      <Materiales pid={pid} destino={{ unidadId: unidad.id }} materiales={unidad.materiales} puedeEditar={puedeEditar} titulo="Material de la unidad" />
    </section>
  );
}

function FilaClase({
  pid,
  clase,
  posicion,
  indiceUnidad,
  unidades,
  puedeEditar,
}: {
  pid: string;
  clase: ClaseResumen;
  posicion: number;
  indiceUnidad: number;
  unidades: UnidadResumen[];
  puedeEditar: boolean;
}) {
  const { pendiente, error, correr } = useAccion();
  const unidad = unidades[indiceUnidad];
  const anterior = unidades[indiceUnidad - 1];
  const siguiente = unidades[indiceUnidad + 1];
  const esPrimera = posicion === 0;
  const esUltima = posicion === unidad.clases.length - 1;
  const mover = (unidadId: string, pos: number) => correr(() => moverClaseAction(pid, clase.id, { unidadId, posicion: pos }));

  const subir = () => (esPrimera ? anterior && mover(anterior.id, anterior.clases.length) : mover(unidad.id, posicion - 1));
  const bajar = () => (esUltima ? siguiente && mover(siguiente.id, 0) : mover(unidad.id, posicion + 1));
  const etiquetas = [
    clase.materiales ? `${clase.materiales} ${clase.materiales === 1 ? "material" : "materiales"}` : null,
    clase.tieneTarea ? "tarea" : null,
    clase.tieneTp ? "TP modelo" : null,
  ].filter(Boolean);

  return (
    <li className="space-y-2 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <Link href={`/registro-docente/planificaciones/${pid}/clases/${clase.id}`} className="min-w-0 flex-1 hover:underline">
          <span className="font-medium">
            Clase {clase.numero} · {clase.titulo}
          </span>
          {clase.temas ? <span className="block truncate text-sm text-[var(--fo-muted)]">{clase.temas}</span> : null}
          {etiquetas.length ? <span className="block text-xs text-[var(--fo-muted)]">{etiquetas.join(" · ")}</span> : null}
        </Link>
        {puedeEditar ? (
          <div className="flex flex-wrap items-center gap-1">
            <button type="button" className={BTN} aria-label="Subir la clase" disabled={pendiente || (esPrimera && !anterior)} onClick={subir}>
              ↑
            </button>
            <button type="button" className={BTN} aria-label="Bajar la clase" disabled={pendiente || (esUltima && !siguiente)} onClick={bajar}>
              ↓
            </button>
            {unidades.length > 1 ? (
              <select
                aria-label="Mover a otra unidad"
                className="fo-input py-1 text-xs"
                value=""
                disabled={pendiente}
                onChange={(e) => {
                  const destino = unidades.find((u) => u.id === e.target.value);
                  if (destino) mover(destino.id, destino.clases.length);
                }}
              >
                <option value="">Mover a…</option>
                {unidades.map((u, k) =>
                  u.id === unidad.id ? null : (
                    <option key={u.id} value={u.id}>
                      Unidad {k + 1}: {u.titulo}
                    </option>
                  ),
                )}
              </select>
            ) : null}
            <button type="button" className={BTN} disabled={pendiente} onClick={() => correr(() => duplicarClaseAction(pid, clase.id))}>
              Duplicar
            </button>
            <BotonBorrar
              pregunta={`¿Borrar la clase ${clase.numero} con su material? Lo que ya quedó en el libro de temas no se toca.`}
              pendiente={pendiente}
              onConfirmar={() => correr(() => borrarClaseAction(pid, clase.id))}
            />
          </div>
        ) : null}
      </div>
      <MensajeError error={error} />
    </li>
  );
}

function AgregarClase({ pid, unidadId }: { pid: string; unidadId: string }) {
  const router = useRouter();
  const { pendiente, error, correr } = useAccion();
  const [titulo, setTitulo] = useState("");
  useAvisoAlSalir(titulo.trim() !== "" && !pendiente);
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        correr(() => agregarClaseAction(pid, unidadId, titulo), (r) => router.push(`/registro-docente/planificaciones/${pid}/clases/${r.id}`));
      }}
    >
      <label className="min-w-[14rem] flex-1">
        <span className="fo-label">Nueva clase</span>
        <input required maxLength={160} value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="La Revolución de Mayo" className="fo-input w-full" />
      </label>
      <button className="fo-btn fo-btn-secondary text-sm" disabled={pendiente}>
        {pendiente ? "Agregando…" : "Agregar clase"}
      </button>
      <div className="w-full">
        <MensajeError error={error} />
      </div>
    </form>
  );
}

function FormUnidad({ pid, unidad, alGuardar }: { pid: string; unidad?: UnidadResumen; alGuardar?: () => void }) {
  const { pendiente, error, correr } = useAccion();
  // lo escrito queda como borrador en este navegador hasta que se guarda
  const inicial = { titulo: unidad?.titulo ?? "", descripcion: unidad?.descripcion ?? "" };
  const { valor, setValor, borrar } = useBorrador(unidad ? `fotoffice:unidad:${unidad.id}` : `fotoffice:unidad-nueva:${pid}`, inicial);
  const { titulo, descripcion } = valor;
  const setTitulo = (t: string) => setValor((v) => ({ ...v, titulo: t }));
  const setDescripcion = (t: string) => setValor((v) => ({ ...v, descripcion: t }));
  useAvisoAlSalir(JSON.stringify(valor) !== JSON.stringify(inicial) && !pendiente);
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        correr(
          () => guardarUnidadAction(pid, { id: unidad?.id, titulo, descripcion }),
          () => {
            borrar();
            alGuardar?.();
          },
        );
      }}
    >
      <label>
        <span className="fo-label">Título de la unidad</span>
        <input required maxLength={160} value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Unidad 2: La Argentina independiente" className="fo-input w-full" />
      </label>
      <label>
        <span className="fo-label">Contenidos y objetivos (opcional)</span>
        <textarea rows={3} maxLength={4000} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className="fo-input w-full" />
      </label>
      <div>
        <button className="fo-btn fo-btn-primary text-sm" disabled={pendiente}>
          {pendiente ? "Guardando…" : unidad ? "Guardar unidad" : "Agregar unidad"}
        </button>
      </div>
      <MensajeError error={error} />
    </form>
  );
}

function AgregarUnidad({ pid, numero }: { pid: string; numero: number }) {
  return (
    <details className="fo-card p-5">
      <summary className="cursor-pointer text-sm text-[var(--fo-accent)]">Agregar la unidad {numero}</summary>
      <div className="mt-3">
        <FormUnidad pid={pid} />
      </div>
    </details>
  );
}
