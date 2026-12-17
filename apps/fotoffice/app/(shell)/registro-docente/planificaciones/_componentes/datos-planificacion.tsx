"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Boton } from "@/components/docente/boton";
import { Tarjeta } from "@/components/docente/tarjeta";
import { NIVELES, NOMBRE_NIVEL, type NivelEducativo } from "@/lib/registro-docente/planificacion";
import { crearPlanificacionAction, editarPlanificacionAction } from "../planificacion-actions";
import { EstadoGuardado, useAutoguardado, useAvisoAlSalir, useBorrador } from "./autoguardado";
import { MensajeError, useAccion } from "./usar-accion";

export type Datos = { titulo: string; materia: string; anio: string; nivel: NivelEducativo; descripcion: string | null };

const VACIA: Datos = { titulo: "", materia: "", anio: "", nivel: "SECUNDARIO", descripcion: null };

const CLAVE_BORRADOR = "fotoffice:planificacion-nueva";

/**
 * Título, materia, año, nivel y descripción. Con `pid` se guarda sola mientras se escribe. Sin `pid`
 * crea una planificación nueva y la abre; hasta que se aprieta «Crear», lo escrito queda como
 * borrador en este navegador y se avisa antes de cerrar la pestaña.
 */
export function DatosPlanificacion({ pid, inicial }: { pid?: string; inicial?: Datos }) {
  return pid && inicial ? <EditarDatos pid={pid} inicial={inicial} /> : <NuevaPlanificacion />;
}

const sinSuscripcion = () => () => {};

function leerHayBorrador(): boolean {
  try {
    return window.localStorage.getItem(CLAVE_BORRADOR) !== null;
  } catch {
    return false; // bloqueado: arranca cerrado
  }
}

/**
 * «Nueva planificación»: un botón primario que despliega el formulario. Si en este navegador quedó un
 * borrador sin crear, arranca abierto para que no quede escondido.
 */
export function NuevaPlanificacionDesplegable() {
  // null: todavía no se tocó el botón, y manda lo que haya en el navegador.
  const [elegido, setAbierto] = useState<boolean | null>(null);
  const hayBorrador = useSyncExternalStore(sinSuscripcion, leerHayBorrador, () => false);
  const abierto = elegido ?? hayBorrador;
  if (!abierto) {
    return (
      <Boton variante="primario" icono={Plus} onClick={() => setAbierto(true)}>
        Nueva planificación
      </Boton>
    );
  }
  return (
    <Tarjeta
      titulo="Nueva planificación"
      acciones={
        <Boton variante="secundario" onClick={() => setAbierto(false)}>
          Cerrar
        </Boton>
      }
    >
      <NuevaPlanificacion />
    </Tarjeta>
  );
}

function EditarDatos({ pid, inicial }: { pid: string; inicial: Datos }) {
  const [d, setD] = useState<Datos>(inicial);
  const { estado, error, guardarYa } = useAutoguardado(d, async (v) =>
    v.titulo.trim() ? editarPlanificacionAction(pid, v) : { ok: false as const, error: "la planificación necesita un título." },
  );
  return (
    <Campos d={d} cambiar={(campo, valor) => setD((x) => ({ ...x, [campo]: valor }))} onSubmit={() => void guardarYa()}>
      <Boton type="submit" variante="secundario" disabled={estado === "guardando" || estado === "al-dia"}>
        Guardar ahora
      </Boton>
      <EstadoGuardado estado={estado} error={error} onReintentar={() => void guardarYa()} />
    </Campos>
  );
}

function NuevaPlanificacion() {
  const router = useRouter();
  const { pendiente, error, correr } = useAccion();
  const { valor: d, setValor: setD, recuperado, borrar } = useBorrador<Datos>(CLAVE_BORRADOR, VACIA);
  const sucio = JSON.stringify(d) !== JSON.stringify(VACIA);
  useAvisoAlSalir(sucio && !pendiente);

  function crear() {
    correr(
      () => crearPlanificacionAction(d),
      (r) => {
        borrar();
        router.push(`/registro-docente/planificaciones/${r.id}`);
      },
    );
  }

  return (
    <Campos d={d} cambiar={(campo, valor) => setD((x) => ({ ...x, [campo]: valor }))} onSubmit={crear}>
      <Boton type="submit" variante="primario" disabled={pendiente}>
        {pendiente ? "Creando…" : "Crear planificación"}
      </Boton>
      {recuperado && sucio ? (
        <span className="text-sm text-[var(--doc-texto-2)]">
          Recuperamos lo que habías escrito. Apretá «Crear planificación» para guardarla.{" "}
          <button type="button" className="min-h-10 underline sm:min-h-0" onClick={borrar}>
            Descartar
          </button>
        </span>
      ) : sucio ? (
        <span className="text-sm text-[var(--doc-texto-2)]">Todavía no está creada: apretá «Crear planificación».</span>
      ) : null}
      <div className="w-full">
        <MensajeError error={error} />
      </div>
    </Campos>
  );
}

function Campos({
  d,
  cambiar,
  onSubmit,
  children,
}: {
  d: Datos;
  cambiar: (campo: keyof Datos, valor: string) => void;
  onSubmit: () => void;
  children: React.ReactNode;
}) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      className="grid gap-3 md:grid-cols-4"
    >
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
      <div className="flex flex-wrap items-center gap-3 md:col-span-4">{children}</div>
    </form>
  );
}
