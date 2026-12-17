"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  MAX_ITEMS_DOCUMENTO,
  MAX_VERSIONES,
  NOMBRE_TIPO_CONSIGNA,
  NOMBRE_TIPO_DOCUMENTO,
  admiteVersiones,
  llevaNota,
  type TipoConsigna,
  type TipoDocumento,
} from "@/lib/registro-docente/banco";
import { moverEnLista, quitarDeLista, resumenEnunciado, textoPuntos, totalDelEditor, urlPdf } from "@/lib/registro-docente/banco-pantalla";
import { LETRAS_VERSION } from "@/lib/registro-docente/versiones";
import { borrarDocumentoAction, crearDocumentoAction, guardarDocumentoAction, regenerarMezclaAction } from "../banco-actions";
import { useAvisoAlSalir } from "./autoguardado";
import { BotonBorrar } from "./boton-borrar";
import { EditorConsigna, type ConsignaGuardada, type GrupoMateriales, type UnidadParaElegir } from "./editor-consigna";
import { MensajeError, useAccion } from "./usar-accion";

const BTN = "fo-btn fo-btn-ghost text-xs";

// ── Crear ─────────────────────────────────────────────────────────────────────────────────────

/** Botón de cada bloque de «Recursos»: elige el tipo (si hay más de uno), pone el título y abre el editor. */
export function CrearDocumento({ pid, unidadId, tipos, etiqueta }: { pid: string; unidadId: string | null; tipos: TipoDocumento[]; etiqueta: string }) {
  const router = useRouter();
  const { pendiente, error, correr } = useAccion();
  const [abierto, setAbierto] = useState(false);
  const [tipo, setTipo] = useState<TipoDocumento>(tipos[0]);
  const [titulo, setTitulo] = useState("");
  if (!abierto) {
    return (
      <button type="button" className="fo-btn fo-btn-secondary text-xs" onClick={() => setAbierto(true)}>
        {etiqueta}
      </button>
    );
  }
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        correr(() => crearDocumentoAction(pid, unidadId, tipo, titulo), (r) => router.push(`/registro-docente/planificaciones/${pid}/documentos/${r.id}`));
      }}
    >
      {tipos.length > 1 ? (
        <label>
          <span className="fo-label">Tipo</span>
          <select className="fo-input" value={tipo} onChange={(e) => setTipo(e.target.value as TipoDocumento)}>
            {tipos.map((t) => (
              <option key={t} value={t}>
                {NOMBRE_TIPO_DOCUMENTO[t]}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="min-w-[14rem] flex-1">
        <span className="fo-label">Título</span>
        <input required maxLength={160} value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder={`${NOMBRE_TIPO_DOCUMENTO[tipo]} 1`} className="fo-input w-full" />
      </label>
      <button className="fo-btn fo-btn-primary text-sm" disabled={pendiente}>
        {pendiente ? "Creando…" : "Crear"}
      </button>
      <button type="button" className="fo-btn fo-btn-ghost text-sm" onClick={() => setAbierto(false)}>
        Cancelar
      </button>
      <div className="w-full">
        <MensajeError error={error} />
      </div>
    </form>
  );
}

// ── Editor ────────────────────────────────────────────────────────────────────────────────────

export type ConsignaDelBanco = {
  id: string;
  unidadId: string;
  tipo: TipoConsigna;
  enunciado: string;
  temas: string;
  puntaje: number;
  puntosJustificacion: number | null;
  archivada: boolean;
};

export type DocumentoEnEditor = {
  id: string;
  unidadId: string | null;
  tipo: TipoDocumento;
  titulo: string;
  instrucciones: string | null;
  versiones: number;
  items: { consignaId: string | null; texto: string | null; puntaje: number | null }[];
};

type Item = { clave: number; consignaId: string | null; texto: string; puntaje: string };

const aTexto = (n: number | null) => (n === null ? "" : String(n).replace(".", ","));

function paraGuardar(titulo: string, instrucciones: string, versiones: number, items: Item[]) {
  return {
    titulo,
    instrucciones: instrucciones.trim() ? instrucciones : null,
    versiones,
    items: items.map((i) => (i.consignaId ? { consignaId: i.consignaId, texto: null, puntaje: i.puntaje.trim() || null } : { consignaId: null, texto: i.texto, puntaje: null })),
  };
}

/**
 * Editor de un documento (TP, prueba, guía…): título, instrucciones, versiones, la lista de ítems
 * y los botones de imprimir. Los PDF salen de lo guardado: con cambios sin guardar, los botones
 * de imprimir quedan apagados hasta guardar.
 */
export function EditorDocumento({
  pid,
  documento,
  banco,
  unidades,
  grupos,
  cursos,
  materiales,
  puedeEditar,
}: {
  pid: string;
  documento: DocumentoEnEditor;
  banco: ConsignaDelBanco[];
  unidades: UnidadParaElegir[];
  grupos: GrupoMateriales[];
  cursos: { id: string; nombre: string }[];
  materiales: { titulo: string; tipo: string; ubicaciones: string[] }[];
  puedeEditar: boolean;
}) {
  const router = useRouter();
  const guardar = useAccion();
  const otra = useAccion();
  const tipo = documento.tipo;
  const conNota = llevaNota(tipo);
  const conVersiones = admiteVersiones(tipo);
  const conTexto = tipo === "GUIA" || tipo === "CUADERNILLO";

  const sec = useRef(0);
  const nueva = () => ++sec.current;
  const [titulo, setTitulo] = useState(documento.titulo);
  const [instrucciones, setInstrucciones] = useState(documento.instrucciones ?? "");
  const [versiones, setVersiones] = useState(documento.versiones);
  const [items, setItems] = useState<Item[]>(() =>
    documento.items.map((i) => ({ clave: nueva(), consignaId: i.consignaId, texto: i.texto ?? "", puntaje: aTexto(i.puntaje) })),
  );
  const [creadas, setCreadas] = useState<ConsignaDelBanco[]>([]);
  const [panel, setPanel] = useState<"agregar" | "nueva" | null>(null);
  const [curso, setCurso] = useState("");
  const [letra, setLetra] = useState<string>("A");

  const guardadoRef = useRef(JSON.stringify(paraGuardar(documento.titulo, documento.instrucciones ?? "", documento.versiones, items)));
  const actual = JSON.stringify(paraGuardar(titulo, instrucciones, versiones, items));
  const sinGuardar = actual !== guardadoRef.current;
  useAvisoAlSalir(sinGuardar && puedeEditar);

  const conocidas = useMemo(() => {
    const m: Record<string, ConsignaDelBanco> = {};
    for (const c of [...banco, ...creadas]) m[c.id] = c;
    return m;
  }, [banco, creadas]);
  const total = totalDelEditor(items, conocidas);

  function agregarConsignas(ids: string[]) {
    // Una consigna va una sola vez por documento: las que ya están no se vuelven a sumar.
    setItems((xs) => {
      const ya = new Set(xs.flatMap((i) => (i.consignaId ? [i.consignaId] : [])));
      const nuevas = [...new Set(ids)].filter((id) => !ya.has(id));
      return [...xs, ...nuevas.map((id) => ({ clave: nueva(), consignaId: id, texto: "", puntaje: "" }))];
    });
  }

  function enviar() {
    const datos = paraGuardar(titulo, instrucciones, versiones, items);
    guardar.correr(
      () => guardarDocumentoAction(pid, documento.id, datos),
      () => {
        guardadoRef.current = JSON.stringify(datos);
        router.refresh();
      },
    );
  }

  const versionesGuardadas = documento.versiones;
  const pdf = (o: { version: string; clave?: boolean }) => urlPdf(pid, documento.id, { ...o, curso: curso || null });
  const enlace = `fo-btn fo-btn-secondary text-sm${sinGuardar ? " pointer-events-none opacity-50" : ""}`;

  return (
    <div className="space-y-6">
      <section className="fo-card grid gap-3 p-5">
        <p className="text-xs uppercase tracking-wide text-[var(--fo-muted)]">{NOMBRE_TIPO_DOCUMENTO[tipo]}</p>
        <label>
          <span className="fo-label">Título</span>
          <input required maxLength={160} disabled={!puedeEditar} value={titulo} onChange={(e) => setTitulo(e.target.value)} className="fo-input w-full" />
        </label>
        <label>
          <span className="fo-label">Instrucciones para el alumno (opcional)</span>
          <textarea
            rows={2}
            maxLength={2000}
            disabled={!puedeEditar}
            value={instrucciones}
            onChange={(e) => setInstrucciones(e.target.value)}
            placeholder="Respondé con lapicera. Tenés 80 minutos."
            className="fo-input w-full"
          />
        </label>
        {conVersiones ? (
          <label className="max-w-[16rem]">
            <span className="fo-label">Versiones (A, B, C, D)</span>
            <select className="fo-input w-full" disabled={!puedeEditar} value={versiones} onChange={(e) => setVersiones(Number(e.target.value))}>
              {Array.from({ length: MAX_VERSIONES }, (_, k) => k + 1).map((n) => (
                <option key={n} value={n}>
                  {n === 1 ? "Una sola versión" : `${n} versiones (${LETRAS_VERSION.slice(0, n).join(", ")})`}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-[var(--fo-muted)]">La versión A sigue el orden de la lista; las otras mezclan el orden de las consignas y de las opciones.</span>
          </label>
        ) : null}
      </section>

      <section className="fo-card space-y-3 p-5">
        <h2 className="font-semibold">Ítems</h2>
        {items.length === 0 ? (
          <p className="text-sm text-[var(--fo-muted)]">Todavía no hay ítems. Agregá consignas del banco{conTexto ? " o un bloque de texto" : ""}.</p>
        ) : (
          <ol className="divide-y rounded border border-[var(--fo-border)]">
            {items.map((it, i) => {
              const c = it.consignaId ? conocidas[it.consignaId] : undefined;
              return (
                <li key={it.clave} className="flex flex-wrap items-start gap-3 p-3">
                  <span className="w-6 shrink-0 text-sm text-[var(--fo-muted)]">{i + 1}.</span>
                  <div className="min-w-0 flex-1 space-y-1">
                    {it.consignaId ? (
                      <>
                        <p className="text-xs text-[var(--fo-muted)]">
                          {c ? NOMBRE_TIPO_CONSIGNA[c.tipo] : "Consigna"}
                          {c?.archivada ? " · archivada" : ""}
                        </p>
                        <p className="text-sm">{c ? resumenEnunciado(c.enunciado) : "Consigna que ya no está en el banco"}</p>
                        {conNota && c ? (
                          <label className="flex flex-wrap items-center gap-2 text-xs text-[var(--fo-muted)]">
                            Puntaje en este documento:
                            <input
                              inputMode="decimal"
                              disabled={!puedeEditar}
                              value={it.puntaje}
                              placeholder={aTexto(c.puntaje)}
                              onChange={(e) => setItems((xs) => xs.map((x) => (x.clave === it.clave ? { ...x, puntaje: e.target.value } : x)))}
                              className="fo-input w-20 py-1 text-xs"
                            />
                            {c.puntosJustificacion !== null ? `+ ${textoPuntos(c.puntosJustificacion)} de justificación` : null}
                          </label>
                        ) : null}
                      </>
                    ) : (
                      <label className="block">
                        <span className="text-xs text-[var(--fo-muted)]">Bloque de texto</span>
                        <textarea
                          rows={3}
                          maxLength={4000}
                          disabled={!puedeEditar}
                          value={it.texto}
                          onChange={(e) => setItems((xs) => xs.map((x) => (x.clave === it.clave ? { ...x, texto: e.target.value } : x)))}
                          className="fo-input w-full"
                        />
                      </label>
                    )}
                  </div>
                  {puedeEditar ? (
                    <div className="flex items-center gap-1">
                      <button type="button" className={BTN} aria-label="Subir el ítem" disabled={i === 0} onClick={() => setItems((xs) => moverEnLista(xs, i, -1))}>
                        ↑
                      </button>
                      <button
                        type="button"
                        className={BTN}
                        aria-label="Bajar el ítem"
                        disabled={i === items.length - 1}
                        onClick={() => setItems((xs) => moverEnLista(xs, i, 1))}
                      >
                        ↓
                      </button>
                      <button type="button" className={`${BTN} text-[var(--fo-danger)]`} onClick={() => setItems((xs) => quitarDeLista(xs, i))}>
                        Quitar
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}

        {puedeEditar ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="fo-btn fo-btn-secondary text-xs" disabled={items.length >= MAX_ITEMS_DOCUMENTO} onClick={() => setPanel(panel === "agregar" ? null : "agregar")}>
              Agregar consignas
            </button>
            <button type="button" className="fo-btn fo-btn-secondary text-xs" disabled={items.length >= MAX_ITEMS_DOCUMENTO} onClick={() => setPanel(panel === "nueva" ? null : "nueva")}>
              Nueva consigna
            </button>
            {conTexto ? (
              <button
                type="button"
                className="fo-btn fo-btn-secondary text-xs"
                disabled={items.length >= MAX_ITEMS_DOCUMENTO}
                onClick={() => setItems((xs) => [...xs, { clave: nueva(), consignaId: null, texto: "", puntaje: "" }])}
              >
                Agregar texto
              </button>
            ) : null}
          </div>
        ) : null}

        {panel === "agregar" ? (
          <ElegirDelBanco
            banco={banco}
            unidades={unidades}
            unidadInicial={documento.unidadId}
            yaEstan={new Set(items.flatMap((i) => (i.consignaId ? [i.consignaId] : [])))}
            alAgregar={(ids) => {
              agregarConsignas(ids);
              setPanel(null);
            }}
          />
        ) : null}
        {panel === "nueva" ? (
          <div className="rounded border border-[var(--fo-border)] p-4">
            <EditorConsigna
              pid={pid}
              unidades={unidades}
              grupos={grupos}
              unidadInicial={documento.unidadId}
              alCancelar={() => setPanel(null)}
              alGuardar={(c: ConsignaGuardada) => {
                setCreadas((xs) => [...xs, { ...c, unidadId: documento.unidadId ?? "", temas: "", archivada: false }]);
                agregarConsignas([c.id]);
                setPanel(null);
              }}
            />
          </div>
        ) : null}

        {conNota ? <p className="text-sm font-medium">Total: {textoPuntos(total)}</p> : null}

        {puedeEditar ? (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="fo-btn fo-btn-primary text-sm" disabled={guardar.pendiente || !sinGuardar} onClick={enviar}>
              {guardar.pendiente ? "Guardando…" : sinGuardar ? "Guardar documento" : "Guardado"}
            </button>
            <MensajeError error={guardar.error} />
          </div>
        ) : null}
      </section>

      <section className="fo-card space-y-2 p-5">
        <h2 className="font-semibold">Material del documento</h2>
        {materiales.length === 0 ? (
          <p className="text-sm text-[var(--fo-muted)]">Las consignas de este documento no tienen material enlazado.</p>
        ) : (
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {materiales.map((m, i) => (
              <li key={i}>
                {m.titulo}
                {m.ubicaciones.length ? <span className="text-[var(--fo-muted)]"> ({m.ubicaciones.join("; ")})</span> : null}
              </li>
            ))}
          </ul>
        )}
        {sinGuardar ? <p className="text-xs text-[var(--fo-muted)]">Se actualiza al guardar.</p> : null}
      </section>

      <section className="fo-card space-y-3 p-5">
        <h2 className="font-semibold">Imprimir</h2>
        {sinGuardar ? <p className="text-sm text-[var(--fo-muted)]">Guardá los cambios para imprimir.</p> : null}
        <label className="block max-w-[20rem]">
          <span className="fo-label">Encabezado de</span>
          <select className="fo-input w-full" value={curso} onChange={(e) => setCurso(e.target.value)}>
            <option value="">Sin curso</option>
            {cursos.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <a href={sinGuardar ? undefined : pdf({ version: "todas" })} target="_blank" rel="noopener" className={enlace} aria-disabled={sinGuardar}>
            Imprimir
          </a>
          {conVersiones && versionesGuardadas > 1 ? (
            <span className="inline-flex items-center gap-1">
              <select aria-label="Versión para imprimir" className="fo-input py-1 text-sm" value={letra} onChange={(e) => setLetra(e.target.value)}>
                {LETRAS_VERSION.slice(0, versionesGuardadas).map((l) => (
                  <option key={l} value={l}>
                    Versión {l}
                  </option>
                ))}
              </select>
              <a href={sinGuardar ? undefined : pdf({ version: letra })} target="_blank" rel="noopener" className={enlace} aria-disabled={sinGuardar}>
                Imprimir versión {letra}
              </a>
            </span>
          ) : null}
          {conNota ? (
            <a href={sinGuardar ? undefined : pdf({ version: "todas", clave: true })} target="_blank" rel="noopener" className={enlace} aria-disabled={sinGuardar}>
              Clave para la docente
            </a>
          ) : (
            <a href={sinGuardar ? undefined : pdf({ version: "todas", clave: true })} target="_blank" rel="noopener" className={enlace} aria-disabled={sinGuardar}>
              Imprimir con respuestas
            </a>
          )}
          {puedeEditar && conVersiones && versionesGuardadas > 1 ? (
            <button
              type="button"
              className="fo-btn fo-btn-ghost text-sm"
              disabled={otra.pendiente}
              onClick={() => otra.correr(() => regenerarMezclaAction(pid, documento.id), () => router.refresh())}
            >
              Mezclar de nuevo
            </button>
          ) : null}
        </div>
        {conVersiones && versionesGuardadas > 1 ? (
          <p className="text-xs text-[var(--fo-muted)]">«Mezclar de nuevo» cambia el orden de las versiones B a D. Si ya imprimiste, las copias nuevas no van a coincidir con las viejas.</p>
        ) : null}
        <MensajeError error={otra.error} />
      </section>

      {puedeEditar ? (
        <div>
          <BotonBorrar
            etiqueta="Borrar documento"
            pregunta="¿Borrar este documento? Las consignas quedan en el banco."
            pendiente={otra.pendiente}
            onConfirmar={() => otra.correr(() => borrarDocumentoAction(pid, documento.id), () => router.push(`/registro-docente/planificaciones/${pid}/recursos`))}
          />
        </div>
      ) : null}
    </div>
  );
}

/** El banco filtrado por la unidad del documento, con casillas para agregar varias de una vez. */
function ElegirDelBanco({
  banco,
  unidades,
  unidadInicial,
  yaEstan,
  alAgregar,
}: {
  banco: ConsignaDelBanco[];
  unidades: UnidadParaElegir[];
  unidadInicial: string | null;
  yaEstan: Set<string>;
  alAgregar: (ids: string[]) => void;
}) {
  const [unidadId, setUnidadId] = useState(unidadInicial ?? "");
  const [texto, setTexto] = useState("");
  const [elegidas, setElegidas] = useState<string[]>([]);
  const buscado = texto.trim().toLowerCase();
  const visibles = banco.filter(
    (c) => !c.archivada && (!unidadId || c.unidadId === unidadId) && (!buscado || `${c.enunciado} ${c.temas}`.toLowerCase().includes(buscado)),
  );
  return (
    <div className="space-y-3 rounded border border-[var(--fo-border)] p-4">
      <div className="flex flex-wrap gap-2">
        <label>
          <span className="fo-label">Unidad</span>
          <select className="fo-input" value={unidadId} onChange={(e) => setUnidadId(e.target.value)}>
            <option value="">Todas</option>
            {unidades.map((u) => (
              <option key={u.id} value={u.id}>
                Unidad {u.numero}: {u.titulo}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-[12rem] flex-1">
          <span className="fo-label">Buscar</span>
          <input className="fo-input w-full" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Palabra del enunciado o tema" />
        </label>
      </div>
      {visibles.length === 0 ? (
        <p className="text-sm text-[var(--fo-muted)]">No hay consignas con ese filtro.</p>
      ) : (
        <ul className="max-h-80 space-y-1 overflow-y-auto">
          {visibles.map((c) => (
            <li key={c.id}>
              <label className={`flex items-start gap-2 text-sm${yaEstan.has(c.id) ? " opacity-60" : ""}`}>
                <input
                  type="checkbox"
                  className="mt-1"
                  disabled={yaEstan.has(c.id)}
                  checked={yaEstan.has(c.id) || elegidas.includes(c.id)}
                  onChange={(e) => setElegidas((xs) => (e.target.checked ? [...xs, c.id] : xs.filter((x) => x !== c.id)))}
                />
                <span>
                  <span className="text-xs text-[var(--fo-muted)]">
                    {NOMBRE_TIPO_CONSIGNA[c.tipo]} · {textoPuntos(c.puntaje)}
                    {yaEstan.has(c.id) ? " · ya está en el documento" : ""}
                  </span>
                  <span className="block">{resumenEnunciado(c.enunciado)}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="fo-btn fo-btn-primary text-xs" disabled={elegidas.length === 0} onClick={() => alAgregar(elegidas)}>
        {elegidas.length ? `Agregar ${elegidas.length === 1 ? "la elegida" : `las ${elegidas.length} elegidas`}` : "Elegí consignas"}
      </button>
    </div>
  );
}
