"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, Copy, Layers, NotebookPen, Pencil, Plus, Save, Trash2, X } from "lucide-react";
import { Boton } from "@/components/docente/boton";
import { BotonIcono } from "@/components/docente/boton-icono";
import { ConfirmarBorrado } from "@/components/docente/confirmar-borrado";
import { EncabezadoUnidad } from "@/components/docente/encabezado-unidad";
import { FichaClase } from "@/components/docente/ficha-clase";
import { ListaOrdenable } from "@/components/docente/lista-ordenable";
import { MenuAcciones } from "@/components/docente/menu-acciones";
import { Tarjeta } from "@/components/docente/tarjeta";
import { Vacio } from "@/components/docente/vacio";
import { useAviso } from "@/components/docente/aviso";
import { tipoDeClase } from "@/lib/registro-docente/ui";
import { CAMPO, ETIQUETA_CAMPO } from "../../_componentes/campos";
import {
  agregarClaseAction,
  borrarClaseAction,
  borrarUnidadAction,
  duplicarClaseAction,
  guardarUnidadAction,
  moverClaseAction,
  moverUnidadAction,
} from "../planificacion-actions";
import { useAvisoAlSalir, useBorrador } from "./autoguardado";
import { Materiales, type MaterialVista } from "./materiales";
import { MensajeError, useAccion } from "./usar-accion";

export type ClaseResumen = { id: string; numero: number; titulo: string; temas: string; materiales: number; tieneTp: boolean; tieneTarea: boolean };
export type UnidadResumen = { id: string; titulo: string; descripcion: string | null; materiales: MaterialVista[]; clases: ClaseResumen[] };

type Correr = ReturnType<typeof useAccion>["correr"];

/**
 * Corre un movimiento con `correr` (que muestra el error al lado, como el resto de la pantalla) y
 * avisa a ListaOrdenable si salió bien: `false` hace que la lista vuelva al orden anterior.
 */
function moverConLista(correr: Correr, fn: () => Promise<{ ok: true } | { ok: false; error: string }>): Promise<boolean> {
  return new Promise((resolve) => {
    correr(async () => {
      try {
        const r = await fn();
        resolve(r.ok);
        return r;
      } catch (e) {
        resolve(false);
        throw e;
      }
    });
  });
}

/**
 * Unidades y clases de la planificación, numeradas de corrido. Las unidades y las clases de cada
 * unidad se reordenan arrastrando desde la manija; para pasar una clase a otra unidad está el ⋯ de
 * la clase, que la deja al final de la unidad elegida.
 */
export function EditorUnidades({ pid, unidades, puedeEditar }: { pid: string; unidades: UnidadResumen[]; puedeEditar: boolean }) {
  const { error, correr } = useAccion();
  const [agregando, setAgregando] = useState(false);
  const numero = unidades.length + 1;

  const formNueva = agregando ? (
    <Tarjeta titulo={`Unidad ${numero}`}>
      <FormUnidad pid={pid} alGuardar={() => setAgregando(false)} alCancelar={() => setAgregando(false)} />
    </Tarjeta>
  ) : null;

  if (unidades.length === 0) {
    return (
      <div className="space-y-4">
        <Vacio
          icono={Layers}
          titulo="Todavía no hay unidades"
          texto={puedeEditar ? "Agregá la primera unidad y después sus clases." : "Esta planificación todavía no tiene unidades."}
          accion={
            puedeEditar && !agregando ? (
              <Boton variante="primario" icono={Plus} onClick={() => setAgregando(true)}>
                Agregar unidad
              </Boton>
            ) : null
          }
        />
        {formNueva}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <MensajeError error={error} />
      <ListaOrdenable
        items={unidades}
        habilitada={puedeEditar}
        onMover={(id, posicion) => moverConLista(correr, () => moverUnidadAction(pid, id, posicion))}
        render={(u, manija) => (
          <Unidad pid={pid} unidad={u} numero={unidades.findIndex((x) => x.id === u.id) + 1} unidades={unidades} puedeEditar={puedeEditar} manija={manija} />
        )}
      />
      {puedeEditar ? (
        formNueva ?? (
          <Boton variante="secundario" icono={Plus} onClick={() => setAgregando(true)}>
            Agregar la unidad {numero}
          </Boton>
        )
      ) : null}
    </div>
  );
}

function Unidad({
  pid,
  unidad,
  numero,
  unidades,
  puedeEditar,
  manija,
}: {
  pid: string;
  unidad: UnidadResumen;
  numero: number;
  unidades: UnidadResumen[];
  puedeEditar: boolean;
  manija: React.ReactNode;
}) {
  const { pendiente, error, correr } = useAccion();
  const [editando, setEditando] = useState(false);
  const [borrando, setBorrando] = useState(false);
  const cantidad = unidad.clases.length;
  // Como hoy: la última unidad que queda no se borra.
  const sePuedeBorrar = unidades.length > 1;

  return (
    <section className="space-y-2 pb-3">
      <EncabezadoUnidad
        numero={numero}
        titulo={unidad.titulo}
        clases={cantidad}
        descripcion={unidad.descripcion}
        acciones={
          puedeEditar ? (
            // Pastilla blanca: los íconos grises se leen bien sobre el degradé.
            <div className="flex items-center gap-0.5 rounded-[10px] bg-[var(--doc-superficie)] p-0.5">
              {manija}
              <BotonIcono icono={editando ? X : Pencil} etiqueta={editando ? "Cerrar la edición" : "Editar la unidad"} onClick={() => setEditando((x) => !x)} />
              {sePuedeBorrar ? (
                <MenuAcciones items={[{ texto: "Borrar unidad", icono: Trash2, peligro: true, onClick: () => setBorrando(true) }]} />
              ) : null}
            </div>
          ) : null
        }
      />
      {puedeEditar && sePuedeBorrar ? (
        <ConfirmarBorrado
          abierto={borrando}
          titulo={`¿Borrar la unidad ${numero}?`}
          detalle={
            cantidad
              ? `Se borra con sus ${cantidad} ${cantidad === 1 ? "clase" : "clases"} y su material. Lo que ya quedó en el libro de temas no se toca.`
              : undefined
          }
          pendiente={pendiente}
          onCancelar={() => setBorrando(false)}
          onConfirmar={() => {
            setBorrando(false);
            correr(() => borrarUnidadAction(pid, unidad.id));
          }}
        />
      ) : null}
      <MensajeError error={error} />

      {editando ? (
        <Tarjeta titulo={`Editar la unidad ${numero}`}>
          <FormUnidad pid={pid} unidad={unidad} alGuardar={() => setEditando(false)} alCancelar={() => setEditando(false)} />
        </Tarjeta>
      ) : null}

      {cantidad ? (
        <>
          <ListaOrdenable
            items={unidad.clases}
            habilitada={puedeEditar}
            onMover={(id, posicion) => moverConLista(correr, () => moverClaseAction(pid, id, { unidadId: unidad.id, posicion }))}
            render={(c, manijaClase) => <FilaClase pid={pid} clase={c} unidad={unidad} unidades={unidades} puedeEditar={puedeEditar} manija={manijaClase} />}
          />
          {puedeEditar ? <AgregarClase pid={pid} unidadId={unidad.id} /> : null}
        </>
      ) : (
        <Vacio
          icono={NotebookPen}
          titulo="Esta unidad todavía no tiene clases"
          texto={puedeEditar ? "Escribí el título de la primera clase." : "Cuando se carguen, van a aparecer acá."}
          accion={puedeEditar ? <AgregarClase pid={pid} unidadId={unidad.id} /> : null}
        />
      )}

      <Materiales pid={pid} destino={{ unidadId: unidad.id }} materiales={unidad.materiales} puedeEditar={puedeEditar} titulo="Material de la unidad" />
    </section>
  );
}

function FilaClase({
  pid,
  clase,
  unidad,
  unidades,
  puedeEditar,
  manija,
}: {
  pid: string;
  clase: ClaseResumen;
  unidad: UnidadResumen;
  unidades: UnidadResumen[];
  puedeEditar: boolean;
  manija: React.ReactNode;
}) {
  const { pendiente, error, correr } = useAccion();
  const { mostrar } = useAviso();
  const [eligiendo, setEligiendo] = useState(false);
  const [borrando, setBorrando] = useState(false);
  const duplicar = () => correr(() => duplicarClaseAction(pid, clase.id), () => mostrar("Clase duplicada"));

  const subtitulo = [
    clase.temas,
    clase.materiales ? `${clase.materiales} ${clase.materiales === 1 ? "material" : "materiales"}` : null,
    // La etiqueta muestra sólo «TP» cuando hay los dos: la tarea se nombra acá.
    clase.tieneTp && clase.tieneTarea ? "con tarea" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-1.5">
      <FichaClase
        numero={clase.numero}
        titulo={clase.titulo}
        subtitulo={subtitulo || undefined}
        tipo={tipoDeClase(clase)}
        href={`/registro-docente/planificaciones/${pid}/clases/${clase.id}`}
        manija={manija}
        acciones={
          puedeEditar ? (
            <>
              {/* En el celular no entran: Duplicar y Borrar quedan en el ⋯ para dejarle lugar al título. */}
              <div className="hidden items-center gap-1 sm:flex">
                <BotonIcono icono={Copy} etiqueta="Duplicar" disabled={pendiente} onClick={duplicar} />
                <BotonIcono icono={Trash2} etiqueta="Borrar" peligro disabled={pendiente} onClick={() => setBorrando(true)} />
              </div>
              <MenuAcciones
                items={[
                  { texto: "Duplicar", icono: Copy, onClick: duplicar },
                  ...(unidades.length > 1 ? [{ texto: "Mover a otra unidad…", icono: ArrowRightLeft, onClick: () => setEligiendo(true) }] : []),
                  { texto: "Borrar", icono: Trash2, peligro: true, onClick: () => setBorrando(true) },
                ]}
              />
            </>
          ) : null
        }
      />
      {puedeEditar ? (
        // Fuera del contenedor que se esconde en el celular: el cuadro se abre desde el ⋯ o desde el cesto.
        <ConfirmarBorrado
          abierto={borrando}
          titulo={`¿Borrar la clase ${clase.numero} con su material?`}
          detalle="Lo que ya quedó en el libro de temas no se toca."
          pendiente={pendiente}
          onCancelar={() => setBorrando(false)}
          onConfirmar={() => {
            setBorrando(false);
            correr(() => borrarClaseAction(pid, clase.id));
          }}
        />
      ) : null}
      {eligiendo ? (
        <ElegirUnidadDestino
          unidades={unidades}
          actual={unidad.id}
          deshabilitado={pendiente}
          onCancelar={() => setEligiendo(false)}
          onElegir={(destino) => {
            setEligiendo(false);
            // Al final de la unidad elegida.
            correr(() => moverClaseAction(pid, clase.id, { unidadId: destino.id, posicion: destino.clases.length }));
          }}
        />
      ) : null}
      <MensajeError error={error} />
    </div>
  );
}

/** Lista de las otras unidades para pasar una clase. Escape o «Cancelar» la cierran. */
export function ElegirUnidadDestino({
  unidades,
  actual,
  deshabilitado = false,
  onElegir,
  onCancelar,
}: {
  unidades: UnidadResumen[];
  actual: string;
  deshabilitado?: boolean;
  onElegir: (destino: UnidadResumen) => void;
  onCancelar: () => void;
}) {
  const primera = useRef<HTMLButtonElement>(null);
  useEffect(() => primera.current?.focus(), []);
  const otras = unidades.map((u, i) => ({ u, numero: i + 1 })).filter(({ u }) => u.id !== actual);

  return (
    <div
      role="group"
      aria-label="Mover a otra unidad"
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancelar();
      }}
      className="ml-3 rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] p-2"
    >
      <p className="px-1 pb-1 text-[12px] font-semibold text-[var(--doc-texto-2)]">Mover la clase al final de:</p>
      <ul className="space-y-0.5">
        {otras.map(({ u, numero }, i) => (
          <li key={u.id}>
            <button
              ref={i === 0 ? primera : undefined}
              type="button"
              disabled={deshabilitado}
              onClick={() => onElegir(u)}
              title={u.titulo}
              className="flex min-h-10 w-full items-center truncate rounded-lg px-2.5 text-left text-[13px] font-medium text-[var(--doc-texto-boton)] transition-colors duration-200 hover:bg-[var(--doc-barra)] disabled:opacity-50 motion-reduce:transition-none sm:min-h-8"
            >
              <span className="truncate">
                Unidad {numero}: {u.titulo}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-1.5 flex justify-end">
        <Boton variante="secundario" onClick={onCancelar}>
          Cancelar
        </Boton>
      </div>
    </div>
  );
}

function AgregarClase({ pid, unidadId }: { pid: string; unidadId: string }) {
  const router = useRouter();
  const { pendiente, error, correr } = useAccion();
  const [titulo, setTitulo] = useState("");
  useAvisoAlSalir(titulo.trim() !== "" && !pendiente);
  return (
    <form
      className="flex w-full flex-wrap items-end gap-2 text-left"
      onSubmit={(e) => {
        e.preventDefault();
        correr(() => agregarClaseAction(pid, unidadId, titulo), (r) => router.push(`/registro-docente/planificaciones/${pid}/clases/${r.id}`));
      }}
    >
      <label className="min-w-0 flex-1 basis-56">
        <span className={ETIQUETA_CAMPO}>Nueva clase</span>
        <input required maxLength={160} value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="La Revolución de Mayo" className={CAMPO} />
      </label>
      <Boton type="submit" variante="secundario" icono={Plus} disabled={pendiente}>
        {pendiente ? "Agregando…" : "Agregar clase"}
      </Boton>
      <div className="w-full">
        <MensajeError error={error} />
      </div>
    </form>
  );
}

function FormUnidad({ pid, unidad, alGuardar, alCancelar }: { pid: string; unidad?: UnidadResumen; alGuardar?: () => void; alCancelar?: () => void }) {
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
        <span className={ETIQUETA_CAMPO}>Título de la unidad</span>
        <input required maxLength={160} value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Unidad 2: La Argentina independiente" className={CAMPO} />
      </label>
      <label>
        <span className={ETIQUETA_CAMPO}>Contenidos y objetivos (opcional)</span>
        <textarea rows={3} maxLength={4000} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className={CAMPO} />
      </label>
      <div className="flex flex-wrap gap-2">
        <Boton type="submit" variante="primario" icono={unidad ? Save : Plus} disabled={pendiente}>
          {pendiente ? "Guardando…" : unidad ? "Guardar unidad" : "Agregar unidad"}
        </Boton>
        {alCancelar ? (
          <Boton variante="secundario" disabled={pendiente} onClick={alCancelar}>
            Cancelar
          </Boton>
        ) : null}
      </div>
      <MensajeError error={error} />
    </form>
  );
}
