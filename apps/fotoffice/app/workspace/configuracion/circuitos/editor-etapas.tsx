"use client";

import { useActionState, useOptimistic, useState, useTransition, type DragEvent } from "react";
import { ArrowDown, ArrowUp, GripVertical, Plus, Trash2 } from "lucide-react";
import type { CircuitoConfig, EtapaConfig } from "@/lib/circuitos/configuracion";
import { ESTADOS_CAPTACION, ETIQUETA_EVENTO, EVENTOS_CONECTADOS, EVENTOS_DE_VENTA, EVENTOS_PARA_TRABAJOS, type Evento } from "@/lib/circuitos/constantes";
import {
  ANCLAS,
  ANCLAS_CON_DIAS_ANTES,
  ANCLAS_CON_HECHO,
  ETIQUETA_ANCLA,
  ETIQUETA_ROL,
  ETIQUETA_SIN_ROL,
  MAX_CLAVE_COMPARTIDA,
  MAX_DIAS,
  ROLES_TAREA,
  type AnclaTarea,
  type RolTarea,
  type TareaModeloDatos,
} from "@/lib/circuitos/tareas-modelo";
import { claseDeColorEtiqueta, NOMBRES_DE_COLOR } from "@/lib/ficha/formato";
import { FASES_DE_GRUPO, GRUPO_INFO, faseDeVista, infoDeFase, type Grupo } from "@/lib/proyectos/grupos-puro";
import {
  archivarEtapaAction,
  borrarEtapaAction,
  crearEtapaAction,
  desarchivarEtapaAction,
  editarEtapaAction,
  guardarReglasAction,
  guardarTareasModeloAction,
  reordenarEtapasAction,
  type EstadoCircuitos,
} from "./actions";
import { Mensaje } from "../ficha/mensaje";

const INICIAL: EstadoCircuitos = { error: null };

const ESTADO_CAPTACION: Record<string, string> = {
  NEW: "Nuevo",
  CONTACTED: "Contactado",
  QUOTED: "Cotizado",
  INTERESTED: "Interesado",
};

function textoDias(d: number): string {
  if (d === 0) return "sin vencimiento";
  return d === 1 ? "vence en 1 día" : `vence en ${d} días`;
}

/** Mueve `id` al lugar de `destino` (antes si sube, después si baja). */
function moverEn(ids: string[], id: string, destino: number): string[] {
  const sin = ids.filter((x) => x !== id);
  const i = Math.max(0, Math.min(destino, sin.length));
  return [...sin.slice(0, i), id, ...sin.slice(i)];
}

function confirmarBorrado(nombre: string) {
  return (e: { preventDefault: () => void }) => {
    if (!window.confirm(`¿Borrar la etapa "${nombre}"? No se puede deshacer.`)) e.preventDefault();
  };
}

// ─── Datos de la etapa ───────────────────────────────────────────────────────

async function despacharEtapa(prev: EstadoCircuitos, fd: FormData): Promise<EstadoCircuitos> {
  switch (fd.get("_accion")) {
    case "guardar":
      return editarEtapaAction(prev, fd);
    case "archivar":
      return archivarEtapaAction(prev, fd);
    case "desarchivar":
      return desarchivarEtapaAction(prev, fd);
    case "borrar":
      return borrarEtapaAction(prev, fd);
    default:
      return { error: "Los datos no son válidos." };
  }
}

type Persona = { id: number; nombre: string };

function DatosEtapa({ e, venta, unica, grupo, esUltima, equipo }: { e: EtapaConfig; venta: boolean; unica: boolean; grupo: Grupo; esUltima: boolean; equipo: Persona[] }) {
  const [estado, enviar, pendiente] = useActionState(despacharEtapa, INICIAL);
  return (
    <form action={enviar} className="space-y-3">
      <input type="hidden" name="id" value={e.id} />
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="fo-field-stack">
          <label className="fo-label" htmlFor={`et-nombre-${e.id}`}>
            Nombre
          </label>
          <input id={`et-nombre-${e.id}`} name="nombre" defaultValue={e.name} maxLength={40} required className="fo-input" />
        </div>
        <div className="fo-field-stack">
          <label className="fo-label" htmlFor={`et-dias-${e.id}`}>
            Días para vencer (0 = nunca)
          </label>
          <input
            id={`et-dias-${e.id}`}
            name="dias"
            type="number"
            min={0}
            max={365}
            defaultValue={e.days}
            required
            className="fo-input"
          />
        </div>
        <div className="fo-field-stack">
          <label className="fo-label" htmlFor={`et-color-${e.id}`}>
            Color
          </label>
          <select id={`et-color-${e.id}`} name="color" defaultValue={e.color} className="fo-input">
            {Object.entries(NOMBRES_DE_COLOR).map(([valor, nombre]) => (
              <option key={valor} value={valor}>
                {nombre}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="fo-field-stack max-w-xs">
        <label className="fo-label" htmlFor={`et-resp-${e.id}`}>
          Responsable de esta etapa
        </label>
        <select id={`et-resp-${e.id}`} name="responsable" defaultValue={e.responsableUserId === null ? "" : String(e.responsableUserId)} className="fo-input">
          <option value="">{venta ? "Quien la tenga (no cambia)" : "El responsable del trabajo"}</option>
          {equipo.map((p) => (
            <option key={p.id} value={String(p.id)}>
              {p.nombre}
            </option>
          ))}
          {e.responsableUserId !== null && !equipo.some((p) => p.id === e.responsableUserId) ? (
            <option value={String(e.responsableUserId)}>Ya no es del equipo</option>
          ) : null}
        </select>
        <p className="text-xs text-[var(--fo-muted)]">
          {venta
            ? "Al llegar a esta etapa, la consulta y sus tareas pasan a esta persona."
            : "Al llegar a esta etapa, el trabajo y sus tareas pasan a esta persona, y le llega un aviso por correo."}
        </p>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="exigeTareas" value="1" defaultChecked={e.requireTasks} />
        Exige tareas completas: no se puede pasar de etapa con tareas obligatorias pendientes
      </label>
      {!venta && grupo !== "MOSTRADOR" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="fo-field-stack">
            <label className="fo-label" htmlFor={`et-fase-${e.id}`}>
              Columna en el tablero de {GRUPO_INFO[grupo].titulo}
            </label>
            <select id={`et-fase-${e.id}`} name="faseVista" defaultValue={e.fase ?? ""} className="fo-input">
              <option value="">Automática ({infoDeFase(grupo, faseDeVista(grupo, { ...e, fase: null }, esUltima)).titulo})</option>
              {FASES_DE_GRUPO[grupo].map((f) => (
                <option key={f} value={f}>
                  {infoDeFase(grupo, f).titulo}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" name="retiraEnLocal" value="1" defaultChecked={e.retiraEnLocal} />
            El cliente lo retira en el local (se ve también en Mostrador)
          </label>
        </div>
      ) : null}
      {!venta && grupo === "MOSTRADOR" ? (
        <p className="text-xs text-[var(--fo-muted)]">En el tablero de Mostrador, la columna de cada etapa la decide su color.</p>
      ) : null}
      {venta ? (
        <div className="fo-field-stack max-w-xs">
          <label className="fo-label" htmlFor={`et-estado-${e.id}`}>
            Estado equivalente en Consultas
          </label>
          <select id={`et-estado-${e.id}`} name="estadoCaptacion" defaultValue={e.leadStatus ?? ""} className="fo-input">
            <option value="">Ninguno (no cambia el estado)</option>
            {ESTADOS_CAPTACION.map((s) => (
              <option key={s} value={s}>
                {ESTADO_CAPTACION[s] ?? s}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" name="_accion" value="guardar" className="fo-btn fo-btn-primary text-xs" disabled={pendiente}>
          Guardar etapa
        </button>
        <button
          type="submit"
          name="_accion"
          value="archivar"
          className="fo-btn fo-btn-ghost text-xs"
          disabled={pendiente || unica}
          title={unica ? "Tiene que quedar al menos una etapa activa" : undefined}
        >
          Archivar
        </button>
        <button
          type="submit"
          name="_accion"
          value="borrar"
          className="fo-btn fo-btn-ghost text-xs text-[var(--fo-danger)]"
          disabled={pendiente || unica}
          onClick={confirmarBorrado(e.name)}
        >
          <Trash2 className="size-3.5" aria-hidden />
          Borrar
        </button>
      </div>
      <p className="text-xs text-[var(--fo-muted)]">
        Archivar la saca de la lista para registros nuevos y conserva el historial. Sólo se puede borrar una etapa que nunca
        se usó.
      </p>
      <Mensaje estado={estado} />
    </form>
  );
}

// ─── Tareas modelo ───────────────────────────────────────────────────────────

type Participante = { id: string; name: string; isActive: boolean };
/** `id` null = tarea nueva (todavía no guardada). */
type TareaFila = TareaModeloDatos & { id: string | null; clave: number };

const TAREA_NUEVA: TareaModeloDatos = {
  title: "", days: 0, required: false, ancla: "ETAPA", hecho: null, rol: null, rolUserId: null, rolParticipanteId: null, claveCompartida: null,
};

function textoDiasDeAncla(ancla: AnclaTarea): string {
  switch (ancla) {
    case "EVENTO":
      return "Días (negativo = antes del evento)";
    case "SI_NO_HECHO":
      return "Días desde el evento (negativo = antes)";
    case "HECHO":
      return "Días después";
    case "AL_CREAR":
      return "Días después de crearlo";
    case "CITA":
      return "Días desde la cita (negativo = antes)";
    default:
      return "Días";
  }
}

function filasDe(e: EtapaConfig): TareaFila[] {
  return e.tareas.map((t, i) => ({ ...t, clave: i }));
}

function TareasModelo({ e, venta, equipo, participantes }: { e: EtapaConfig; venta: boolean; equipo: Persona[]; participantes: Participante[] }) {
  const [estado, enviar, pendiente] = useActionState(guardarTareasModeloAction, INICIAL);
  const [filas, setFilas] = useState<TareaFila[]>(() => filasDe(e));
  const [siguiente, setSiguiente] = useState(e.tareas.length);
  // Al guardar, las tareas nuevas reciben su id: se toma la lista del servidor para que el
  // próximo guardado las actualice en lugar de crearlas de nuevo.
  const firma = e.tareas.map((t) => t.id).join(",");
  const [firmaVista, setFirmaVista] = useState(firma);
  if (firma !== firmaVista) {
    setFirmaVista(firma);
    setFilas(filasDe(e));
    setSiguiente(e.tareas.length);
  }
  const cambiar = (clave: number, parte: Partial<TareaModeloDatos>) =>
    setFilas((fs) => fs.map((f) => (f.clave === clave ? { ...f, ...parte } : f)));
  const cambiarAncla = (f: TareaFila, ancla: AnclaTarea) =>
    cambiar(f.clave, {
      ancla,
      days: ANCLAS_CON_DIAS_ANTES.includes(ancla) ? f.days : Math.max(0, f.days),
      hecho: ANCLAS_CON_HECHO.includes(ancla) ? (f.hecho ?? EVENTOS_PARA_TRABAJOS[0] ?? null) : null,
    });
  const lista = filas.map((f) => {
    // En venta y con «Al entrar a la etapa» la tarea es del responsable, como siempre.
    const conRol = !venta && f.ancla !== "ETAPA";
    return {
      ...(f.id ? { id: f.id } : {}),
      title: f.title,
      days: f.days,
      required: f.required,
      ancla: venta ? "ETAPA" : f.ancla,
      hecho: ANCLAS_CON_HECHO.includes(f.ancla) ? f.hecho : null,
      rol: conRol ? f.rol : null,
      rolUserId: conRol && f.rol === "PERSONA" ? f.rolUserId : null,
      rolParticipanteId: conRol && f.rol === "PARTICIPANTE" ? f.rolParticipanteId : null,
      claveCompartida: venta ? null : f.claveCompartida,
    };
  });
  return (
    <form action={enviar} className="space-y-2">
      <input type="hidden" name="id" value={e.id} />
      <input type="hidden" name="tareas" value={JSON.stringify(lista)} />
      <h4 className="text-sm font-semibold">{venta ? "Tareas que se crean al entrar" : "Tareas de esta etapa"}</h4>
      {filas.length === 0 ? <p className="text-xs text-[var(--fo-muted)]">Ninguna.</p> : null}
      <ul className="space-y-2">
        {filas.map((f, i) => {
          const pre = `tm-${e.id}-${f.clave}`;
          const conDiasAntes = ANCLAS_CON_DIAS_ANTES.includes(f.ancla);
          const hechos: readonly Evento[] =
            f.hecho && !EVENTOS_PARA_TRABAJOS.includes(f.hecho) ? [...EVENTOS_PARA_TRABAJOS, f.hecho] : EVENTOS_PARA_TRABAJOS;
          return (
            <li key={f.clave} className="space-y-2 rounded-md border border-[var(--fo-border)] p-2">
              <div className="flex flex-wrap items-center gap-2">
                <label className="sr-only" htmlFor={pre}>
                  Tarea {i + 1}
                </label>
                <input
                  id={pre}
                  value={f.title}
                  onChange={(ev) => cambiar(f.clave, { title: ev.target.value })}
                  maxLength={120}
                  required
                  className="fo-input min-w-0 flex-1"
                  placeholder="Por ejemplo: Llamar al cliente"
                />
                {f.ancla !== "ANUAL" ? (
                  <label className="flex items-center gap-1 text-xs">
                    {textoDiasDeAncla(venta ? "ETAPA" : f.ancla)}
                    <input
                      type="number"
                      min={conDiasAntes ? -MAX_DIAS : 0}
                      max={MAX_DIAS}
                      value={f.days}
                      onChange={(ev) => {
                        const n = Math.trunc(Number(ev.target.value) || 0);
                        cambiar(f.clave, { days: Math.min(MAX_DIAS, Math.max(conDiasAntes ? -MAX_DIAS : 0, n)) });
                      }}
                      className="fo-input w-20"
                    />
                  </label>
                ) : null}
                <label className="flex items-center gap-1 text-xs">
                  <input type="checkbox" checked={f.required} onChange={(ev) => cambiar(f.clave, { required: ev.target.checked })} />
                  Obligatoria
                </label>
                <button
                  type="button"
                  className="fo-icon-btn"
                  onClick={() => setFilas((fs) => fs.filter((x) => x.clave !== f.clave))}
                  aria-label={`Quitar la tarea ${f.title || i + 1}`}
                  title="Quitar"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
              {venta ? null : (
                <div className="flex flex-wrap items-end gap-2 text-xs">
                  <div className="fo-field-stack">
                    <label className="fo-label" htmlFor={`${pre}-ancla`}>
                      Cuándo vence
                    </label>
                    <select id={`${pre}-ancla`} value={f.ancla} onChange={(ev) => cambiarAncla(f, ev.target.value as AnclaTarea)} className="fo-input">
                      {ANCLAS.map((a) => (
                        <option key={a} value={a}>
                          {ETIQUETA_ANCLA[a]}
                        </option>
                      ))}
                    </select>
                  </div>
                  {ANCLAS_CON_HECHO.includes(f.ancla) ? (
                    <div className="fo-field-stack">
                      <label className="fo-label" htmlFor={`${pre}-hecho`}>
                        {f.ancla === "HECHO" ? "Después de:" : "Si no pasó:"}
                      </label>
                      <select
                        id={`${pre}-hecho`}
                        value={f.hecho ?? ""}
                        onChange={(ev) => cambiar(f.clave, { hecho: (ev.target.value || null) as Evento | null })}
                        className="fo-input"
                        required
                      >
                        {hechos.map((h) => (
                          <option key={h} value={h}>
                            {ETIQUETA_EVENTO[h]}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                  {f.ancla === "ETAPA" ? (
                    <p className="pb-2 text-[var(--fo-muted)]">La hace el responsable del trabajo.</p>
                  ) : (
                    <>
                      <div className="fo-field-stack">
                        <label className="fo-label" htmlFor={`${pre}-rol`}>
                          Quién la hace
                        </label>
                        <select
                          id={`${pre}-rol`}
                          value={f.rol ?? ""}
                          onChange={(ev) => cambiar(f.clave, { rol: (ev.target.value || null) as RolTarea | null })}
                          className="fo-input"
                        >
                          <option value="">{ETIQUETA_SIN_ROL}</option>
                          {ROLES_TAREA.map((r) => (
                            <option key={r} value={r}>
                              {ETIQUETA_ROL[r]}
                            </option>
                          ))}
                        </select>
                      </div>
                      {f.rol === "PERSONA" ? (
                        <div className="fo-field-stack">
                          <label className="fo-label" htmlFor={`${pre}-persona`}>
                            Persona
                          </label>
                          <select
                            id={`${pre}-persona`}
                            value={f.rolUserId === null ? "" : String(f.rolUserId)}
                            onChange={(ev) => cambiar(f.clave, { rolUserId: ev.target.value ? Number(ev.target.value) : null })}
                            className="fo-input"
                            required
                          >
                            <option value="">Elegí a alguien</option>
                            {equipo.map((p) => (
                              <option key={p.id} value={String(p.id)}>
                                {p.nombre}
                              </option>
                            ))}
                            {f.rolUserId !== null && !equipo.some((p) => p.id === f.rolUserId) ? (
                              <option value={String(f.rolUserId)}>Ya no es del equipo</option>
                            ) : null}
                          </select>
                        </div>
                      ) : null}
                      {f.rol === "PARTICIPANTE" ? (
                        <div className="fo-field-stack">
                          <label className="fo-label" htmlFor={`${pre}-participante`}>
                            Participante
                          </label>
                          <select
                            id={`${pre}-participante`}
                            value={f.rolParticipanteId ?? ""}
                            onChange={(ev) => cambiar(f.clave, { rolParticipanteId: ev.target.value || null })}
                            className="fo-input"
                            required
                          >
                            <option value="">Elegí un participante</option>
                            {participantes.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.isActive ? p.name : `${p.name} (dado de baja)`}
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : null}
                    </>
                  )}
                  <div className="fo-field-stack">
                    <label className="fo-label" htmlFor={`${pre}-clave`}>
                      Clave para no duplicar (opcional)
                    </label>
                    <input
                      id={`${pre}-clave`}
                      value={f.claveCompartida ?? ""}
                      onChange={(ev) => cambiar(f.clave, { claveCompartida: ev.target.value.toLowerCase() || null })}
                      maxLength={MAX_CLAVE_COMPARTIDA}
                      className="fo-input"
                      placeholder="pre-evento:confirmar-horarios"
                    />
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="fo-btn fo-btn-ghost text-xs"
          onClick={() => {
            setFilas((fs) => [...fs, { ...TAREA_NUEVA, id: null, clave: siguiente }]);
            setSiguiente((n) => n + 1);
          }}
          disabled={filas.length >= 30}
        >
          <Plus className="size-3.5" aria-hidden />
          Agregar tarea
        </button>
        <button type="submit" className="fo-btn fo-btn-secondary text-xs" disabled={pendiente}>
          Guardar tareas
        </button>
      </div>
      <p className="text-xs text-[var(--fo-muted)]">
        {venta
          ? "Cambiar esta lista no toca las tareas que ya se crearon."
          : "Cambiar esta lista no toca las tareas de etapa que ya se crearon. Las que vencen según el evento, un hecho o cada año las crea «Mi día» (hay que encenderlo en Equipo para elegirlas) y, mientras siguen abiertas, se les actualiza la fecha y quién las hace. Dos tareas con la misma clave crean una sola por pedido."}
      </p>
      <Mensaje estado={estado} />
    </form>
  );
}

// ─── Avance automático ───────────────────────────────────────────────────────

function Reglas({ e, venta }: { e: EtapaConfig; venta: boolean }) {
  const [estado, enviar, pendiente] = useActionState(guardarReglasAction, INICIAL);
  // Las consultas escuchan hechos de venta; los trabajos, los de su producción (etapa 4 de Proyectos).
  const eventos = venta ? EVENTOS_DE_VENTA : EVENTOS_PARA_TRABAJOS;
  return (
    <form action={enviar} className="space-y-2">
      <input type="hidden" name="id" value={e.id} />
      <fieldset className="space-y-1">
        <legend className="text-sm font-semibold">Avanza sola a esta etapa cuando…</legend>
        {eventos.map((ev) => {
          const conectado = EVENTOS_CONECTADOS.includes(ev);
          return (
            <label key={ev} className="flex flex-wrap items-center gap-2 text-sm">
              <input type="checkbox" name="evento" value={ev} defaultChecked={e.reglas.includes(ev)} />
              {ETIQUETA_EVENTO[ev]}
              {conectado ? null : (
                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">Todavía no conectado</span>
              )}
            </label>
          );
        })}
      </fieldset>
      <button type="submit" className="fo-btn fo-btn-secondary text-xs" disabled={pendiente}>
        Guardar avance automático
      </button>
      <p className="text-xs text-[var(--fo-muted)]">
        {venta
          ? "Sólo avanza hacia adelante: nunca hace retroceder un registro."
          : "Sólo avanza hacia adelante y no mueve los trabajos suspendidos ni los «para revisar». Si cambia de responsable, le llega el aviso por correo."}
      </p>
      <Mensaje estado={estado} />
    </form>
  );
}

// ─── Editor ──────────────────────────────────────────────────────────────────

function EtapaArchivada({ e }: { e: EtapaConfig }) {
  const [estado, enviar, pendiente] = useActionState(despacharEtapa, INICIAL);
  return (
    <li className="space-y-1 py-2">
      <form action={enviar} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="id" value={e.id} />
        <span className={`rounded-full px-2 py-0.5 text-xs ${claseDeColorEtiqueta(e.color)}`}>{e.name}</span>
        <button type="submit" name="_accion" value="desarchivar" className="fo-btn fo-btn-ghost text-xs" disabled={pendiente}>
          Volver a activar
        </button>
        <button
          type="submit"
          name="_accion"
          value="borrar"
          className="fo-btn fo-btn-ghost text-xs text-[var(--fo-danger)]"
          disabled={pendiente}
          onClick={confirmarBorrado(e.name)}
        >
          Borrar
        </button>
      </form>
      <Mensaje estado={estado} />
    </li>
  );
}

function NuevaEtapa({ circuitoId }: { circuitoId: string }) {
  const [estado, crear, creando] = useActionState(crearEtapaAction, INICIAL);
  return (
    <form action={crear} className="space-y-2">
      <input type="hidden" name="circuitoId" value={circuitoId} />
      <div className="flex flex-wrap items-end gap-2">
        <div className="fo-field-stack min-w-0 flex-1">
          <label className="fo-label" htmlFor="et-nueva">
            Nueva etapa
          </label>
          <input id="et-nueva" name="nombre" maxLength={40} required className="fo-input" placeholder="Por ejemplo: Seña cobrada" />
        </div>
        <div className="fo-field-stack">
          <label className="fo-label" htmlFor="et-nueva-dias">
            Días
          </label>
          <input id="et-nueva-dias" name="dias" type="number" min={0} max={365} defaultValue={0} className="fo-input w-24" />
        </div>
        <div className="fo-field-stack">
          <label className="fo-label" htmlFor="et-nueva-color">
            Color
          </label>
          <select id="et-nueva-color" name="color" defaultValue="gris" className="fo-input">
            {Object.entries(NOMBRES_DE_COLOR).map(([valor, nombre]) => (
              <option key={valor} value={valor}>
                {nombre}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="fo-btn fo-btn-primary text-sm" disabled={creando}>
          <Plus className="size-4" aria-hidden />
          Agregar al final
        </button>
      </div>
      <Mensaje estado={estado} />
    </form>
  );
}

export function EditorEtapas({ circuito, equipo, participantes }: { circuito: CircuitoConfig; equipo: Persona[]; participantes: Participante[] }) {
  const activas = circuito.etapas.filter((e) => !e.archivada);
  const archivadas = circuito.etapas.filter((e) => e.archivada);
  const porId = new Map(circuito.etapas.map((e) => [e.id, e]));
  const [orden, setOrden] = useOptimistic(activas.map((e) => e.id));
  const [estadoOrden, setEstadoOrden] = useState<EstadoCircuitos>(INICIAL);
  const [guardando, startTransition] = useTransition();
  const [arrastrada, setArrastrada] = useState<string | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);
  const venta = circuito.kind === "VENTA";

  function guardarOrden(nuevo: string[]) {
    if (nuevo.join() === orden.join()) return;
    startTransition(async () => {
      setOrden(nuevo);
      const fd = new FormData();
      fd.set("circuitoId", circuito.id);
      for (const id of nuevo) fd.append("etapa", id);
      const r = await reordenarEtapasAction(undefined, fd);
      setEstadoOrden(r);
    });
  }

  function alSoltar(ev: DragEvent, destinoId: string) {
    ev.preventDefault();
    const id = arrastrada ?? ev.dataTransfer.getData("text/plain");
    setArrastrada(null);
    setSobre(null);
    if (!id || id === destinoId || !orden.includes(id)) return;
    guardarOrden(moverEn(orden, id, orden.indexOf(destinoId)));
  }

  return (
    <section id="etapas" className="fo-card space-y-4 p-5" aria-labelledby="et-titulo">
      <div className="space-y-1">
        <h2 id="et-titulo" className="text-base font-semibold">
          Etapas de “{circuito.name}”
        </h2>
        <p className="text-sm text-[var(--fo-muted)]">
          Arrastrá las etapas o usá las flechas para cambiar el orden. Cambiar el orden no mueve ningún registro de su etapa.
        </p>
      </div>
      <ol className="space-y-2" aria-busy={guardando}>
        {orden.map((id, i) => {
          const e = porId.get(id);
          if (!e) return null;
          return (
            <li
              key={id}
              onDragOver={(ev) => {
                ev.preventDefault();
                ev.dataTransfer.dropEffect = "move";
                if (sobre !== id) setSobre(id);
              }}
              onDrop={(ev) => alSoltar(ev, id)}
              className={`rounded-lg border bg-[var(--fo-surface,white)] ${
                sobre === id && arrastrada !== id ? "border-[var(--fo-accent,#1d4ed8)]" : "border-[var(--fo-border)]"
              } ${arrastrada === id ? "opacity-50" : ""}`}
            >
              <details>
                {/* Sólo el encabezado se arrastra: así los campos de adentro se pueden seleccionar. */}
                <summary
                  draggable
                  onDragStart={(ev) => {
                    ev.dataTransfer.effectAllowed = "move";
                    ev.dataTransfer.setData("text/plain", id);
                    setArrastrada(id);
                  }}
                  onDragEnd={() => {
                    setArrastrada(null);
                    setSobre(null);
                  }}
                  className="flex cursor-pointer list-none flex-wrap items-center gap-2 p-3"
                >
                  <GripVertical className="size-4 cursor-grab text-[var(--fo-muted)]" aria-hidden />
                  <span className="w-6 text-right text-xs text-[var(--fo-muted)]">{i + 1}.</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${claseDeColorEtiqueta(e.color)}`}>{e.name}</span>
                  <span className="text-xs text-[var(--fo-muted)]">
                    {textoDias(e.days)}
                    {e.tareas.length ? ` · ${e.tareas.length === 1 ? "1 tarea" : `${e.tareas.length} tareas`}` : ""}
                    {e.reglas.length ? " · avanza sola" : ""}
                    {e.requireTasks ? " · exige tareas" : ""}
                  </span>
                  <span className="ml-auto flex items-center gap-1">
                    <button
                      type="button"
                      className="fo-icon-btn"
                      disabled={guardando || i === 0}
                      onClick={(ev) => {
                        ev.preventDefault();
                        guardarOrden(moverEn(orden, id, i - 1));
                      }}
                      aria-label={`Subir ${e.name}`}
                      title="Subir"
                    >
                      <ArrowUp className="size-4" />
                    </button>
                    <button
                      type="button"
                      className="fo-icon-btn"
                      disabled={guardando || i === orden.length - 1}
                      onClick={(ev) => {
                        ev.preventDefault();
                        guardarOrden(moverEn(orden, id, i + 1));
                      }}
                      aria-label={`Bajar ${e.name}`}
                      title="Bajar"
                    >
                      <ArrowDown className="size-4" />
                    </button>
                  </span>
                </summary>
                <div className="space-y-5 border-t border-[var(--fo-border)] p-4">
                  <DatosEtapa e={e} venta={venta} unica={orden.length === 1} grupo={circuito.grupo} esUltima={e.id === orden.at(-1)} equipo={equipo} />
                  <TareasModelo e={e} venta={venta} equipo={equipo} participantes={participantes} />
                  <Reglas e={e} venta={venta} />
                </div>
              </details>
            </li>
          );
        })}
      </ol>
      <Mensaje estado={estadoOrden} />
      <NuevaEtapa circuitoId={circuito.id} />
      {archivadas.length ? (
        <div className="space-y-1">
          <h3 className="text-sm font-semibold">Archivadas</h3>
          <ul className="divide-y divide-[var(--fo-border)]">
            {archivadas.map((e) => (
              <EtapaArchivada key={e.id} e={e} />
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
