"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import {
  MAX_OPCIONES,
  MAX_RENGLONES,
  MIN_OPCIONES,
  NOMBRE_TIPO_CONSIGNA,
  TIPOS_CONSIGNA,
  validarConsigna,
  type ConsignaEntrada,
  type TipoConsigna,
} from "@/lib/registro-docente/banco";
import { leerRenglones, marcarCorrecta, moverEnLista, quitarDeLista } from "@/lib/registro-docente/banco-pantalla";
import Link from "next/link";
import { archivarConsignaAction, borrarConsignaAction, guardarConsignaAction } from "../banco-actions";
import { BotonBorrar } from "./boton-borrar";
import { MensajeError, useAccion } from "./usar-accion";

const BTN = "fo-btn fo-btn-ghost text-xs";

export type UnidadParaElegir = { id: string; numero: number; titulo: string; clases: { id: string; numero: number; titulo: string }[] };
export type GrupoMateriales = { clave: string; titulo: string; materiales: { id: string; titulo: string; tipo: string }[] };

export type ConsignaEditable = {
  id: string;
  unidadId: string;
  claseId: string | null;
  tipo: TipoConsigna;
  enunciado: string;
  puntaje: number;
  opciones: string[] | null;
  correcta: number | null;
  verdadera: boolean | null;
  pideJustificacion: boolean;
  puntosJustificacion: number | null;
  respuestaJustificacion: string | null;
  respuestaEsperada: string | null;
  renglones: number;
  temas: string;
  materiales: { materialId: string; ubicacion: string | null }[];
};

/** Lo que el editor le avisa a quien lo abrió (el editor de documento la agrega a su lista). */
export type ConsignaGuardada = { id: string; tipo: TipoConsigna; enunciado: string; puntaje: number; puntosJustificacion: number | null };

type Opcion = { texto: string; correcta: boolean };

const numeroATexto = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n).replace(".", ","));

/**
 * Formulario de una consigna del banco. Las opciones de una opción múltiple se guardan como lista
 * de { texto, correcta }: al subir, bajar o borrar una, la marca de correcta sigue a su texto. Antes
 * de mandar se valida acá con las mismas reglas que el servidor (que igual vuelve a validar).
 */
export function EditorConsigna({
  pid,
  unidades,
  grupos,
  inicial,
  unidadInicial,
  claseInicial,
  alGuardar,
  alCancelar,
}: {
  pid: string;
  unidades: UnidadParaElegir[];
  grupos: GrupoMateriales[];
  inicial?: ConsignaEditable | null;
  unidadInicial?: string | null;
  claseInicial?: string | null;
  alGuardar?: (c: ConsignaGuardada) => void;
  alCancelar?: () => void;
}) {
  const router = useRouter();
  const idForm = useId();
  const { pendiente, error, setError, correr } = useAccion();

  const primeraUnidad = unidades.find((u) => u.id === (inicial?.unidadId ?? unidadInicial))?.id ?? unidades[0]?.id ?? "";
  const [unidadId, setUnidadId] = useState(primeraUnidad);
  const [claseId, setClaseId] = useState(inicial ? (inicial.claseId ?? "") : (claseInicial ?? ""));
  const [tipo, setTipo] = useState<TipoConsigna>(inicial?.tipo ?? "DESARROLLO");
  const [enunciado, setEnunciado] = useState(inicial?.enunciado ?? "");
  const [puntaje, setPuntaje] = useState(numeroATexto(inicial?.puntaje ?? 1));
  const [opciones, setOpciones] = useState<Opcion[]>(
    inicial?.opciones?.map((t, i) => ({ texto: t, correcta: i === inicial.correcta })) ?? [
      { texto: "", correcta: true },
      { texto: "", correcta: false },
    ],
  );
  const [verdadera, setVerdadera] = useState<boolean | null>(inicial?.verdadera ?? null);
  const [pideJustificacion, setPideJustificacion] = useState(inicial?.pideJustificacion ?? false);
  const [puntosJustificacion, setPuntosJustificacion] = useState(numeroATexto(inicial?.puntosJustificacion ?? null));
  const [respuestaJustificacion, setRespuestaJustificacion] = useState(inicial?.respuestaJustificacion ?? "");
  const [respuestaEsperada, setRespuestaEsperada] = useState(inicial?.respuestaEsperada ?? "");
  const [renglones, setRenglones] = useState(String(inicial?.renglones ?? 6));
  const [temas, setTemas] = useState(inicial?.temas ?? "");
  const [materiales, setMateriales] = useState<Record<string, string>>(
    Object.fromEntries((inicial?.materiales ?? []).map((m) => [m.materialId, m.ubicacion ?? ""])),
  );

  const unidad = unidades.find((u) => u.id === unidadId);
  const clasesDeLaUnidad = unidad?.clases ?? [];

  function entrada(): ConsignaEntrada {
    const falsaConJustificacion = tipo === "VERDADERO_FALSO" && verdadera === false && pideJustificacion;
    return {
      tipo,
      enunciado,
      puntaje,
      opciones: tipo === "OPCION_MULTIPLE" ? opciones : [],
      verdadera: tipo === "VERDADERO_FALSO" ? verdadera : null,
      pideJustificacion: falsaConJustificacion,
      puntosJustificacion: falsaConJustificacion ? puntosJustificacion : null,
      respuestaJustificacion: falsaConJustificacion ? respuestaJustificacion : null,
      respuestaEsperada: tipo === "DESARROLLO" ? respuestaEsperada : null,
      renglones: tipo === "DESARROLLO" ? leerRenglones(renglones) : null,
      temas,
    };
  }

  function guardar() {
    if (!unidadId) return setError("Elegí la unidad.");
    const e = entrada();
    const v = validarConsigna(e);
    if (!v.ok) return setError(v.error);
    const enlaces = Object.entries(materiales).map(([materialId, ubicacion]) => ({ materialId, ubicacion: ubicacion.trim() || null }));
    correr(
      () => guardarConsignaAction(pid, { id: inicial?.id ?? null, unidadId, claseId: claseId || null, entrada: e, materiales: enlaces }),
      (r) => {
        if (alGuardar) {
          alGuardar({
            id: r.id,
            tipo: v.datos.tipo,
            enunciado: v.datos.enunciado,
            puntaje: v.datos.puntaje,
            puntosJustificacion: v.datos.pideJustificacion ? v.datos.puntosJustificacion : null,
          });
          router.refresh();
        } else {
          router.push(`/registro-docente/planificaciones/${pid}/recursos#banco`);
        }
      },
    );
  }

  const cambiarOpcion = (i: number, texto: string) => setOpciones((xs) => xs.map((o, k) => (k === i ? { texto, correcta: o.correcta } : o)));

  return (
    <form
      className="grid gap-4"
      onSubmit={(ev) => {
        ev.preventDefault();
        guardar();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <label>
          <span className="fo-label">Unidad</span>
          <select
            className="fo-input w-full"
            value={unidadId}
            onChange={(e) => {
              setUnidadId(e.target.value);
              setClaseId("");
            }}
          >
            {unidades.map((u) => (
              <option key={u.id} value={u.id}>
                Unidad {u.numero}: {u.titulo}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="fo-label">Clase (opcional)</span>
          <select className="fo-input w-full" value={claseId} onChange={(e) => setClaseId(e.target.value)}>
            <option value="">Toda la unidad</option>
            {clasesDeLaUnidad.map((c) => (
              <option key={c.id} value={c.id}>
                Clase {c.numero}: {c.titulo}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="fo-label">Tipo de consigna</span>
          <select className="fo-input w-full" value={tipo} onChange={(e) => setTipo(e.target.value as TipoConsigna)}>
            {TIPOS_CONSIGNA.map((t) => (
              <option key={t} value={t}>
                {NOMBRE_TIPO_CONSIGNA[t]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label>
        <span className="fo-label">{tipo === "VERDADERO_FALSO" ? "Afirmación" : "Enunciado"}</span>
        <textarea required rows={3} maxLength={4000} value={enunciado} onChange={(e) => setEnunciado(e.target.value)} className="fo-input w-full" />
      </label>

      <label className="max-w-[12rem]">
        <span className="fo-label">Puntaje (puntos)</span>
        <input inputMode="decimal" value={puntaje} onChange={(e) => setPuntaje(e.target.value)} placeholder="2" className="fo-input w-full" />
      </label>

      {tipo === "OPCION_MULTIPLE" ? (
        <fieldset className="space-y-2">
          <legend className="fo-label">Opciones (marcá la correcta)</legend>
          {opciones.map((o, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <input
                type="radio"
                name={`correcta-${idForm}`}
                aria-label={`La opción ${i + 1} es la correcta`}
                checked={o.correcta}
                onChange={() => setOpciones((xs) => marcarCorrecta(xs, i))}
              />
              <input
                value={o.texto}
                maxLength={1000}
                onChange={(e) => cambiarOpcion(i, e.target.value)}
                placeholder={`Opción ${i + 1}`}
                className="fo-input min-w-[12rem] flex-1"
              />
              <button type="button" className={BTN} aria-label="Subir la opción" disabled={i === 0} onClick={() => setOpciones((xs) => moverEnLista(xs, i, -1))}>
                ↑
              </button>
              <button
                type="button"
                className={BTN}
                aria-label="Bajar la opción"
                disabled={i === opciones.length - 1}
                onClick={() => setOpciones((xs) => moverEnLista(xs, i, 1))}
              >
                ↓
              </button>
              <button
                type="button"
                className={`${BTN} text-[var(--fo-danger)]`}
                disabled={opciones.length <= MIN_OPCIONES}
                onClick={() => setOpciones((xs) => quitarDeLista(xs, i))}
              >
                Quitar
              </button>
            </div>
          ))}
          {opciones.length < MAX_OPCIONES ? (
            <button type="button" className="fo-btn fo-btn-secondary text-xs" onClick={() => setOpciones((xs) => [...xs, { texto: "", correcta: false }])}>
              Agregar opción
            </button>
          ) : null}
          {!opciones.some((o) => o.correcta) ? <p className="text-sm text-[var(--fo-muted)]">Ninguna opción está marcada como correcta: elegí una.</p> : null}
        </fieldset>
      ) : null}

      {tipo === "VERDADERO_FALSO" ? (
        <fieldset className="space-y-3">
          <legend className="fo-label">La afirmación es…</legend>
          <div className="flex gap-4">
            <label className="flex items-center gap-2">
              <input type="radio" name={`vf-${idForm}`} checked={verdadera === true} onChange={() => setVerdadera(true)} /> Verdadera
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name={`vf-${idForm}`} checked={verdadera === false} onChange={() => setVerdadera(false)} /> Falsa
            </label>
          </div>
          {verdadera === false ? (
            <div className="grid gap-3 rounded border border-[var(--fo-border)] p-3">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={pideJustificacion} onChange={(e) => setPideJustificacion(e.target.checked)} />
                Pedir que justifique por qué es falsa
              </label>
              {pideJustificacion ? (
                <>
                  <label className="max-w-[12rem]">
                    <span className="fo-label">Puntos de la justificación</span>
                    <input inputMode="decimal" value={puntosJustificacion} onChange={(e) => setPuntosJustificacion(e.target.value)} className="fo-input w-full" />
                  </label>
                  <label>
                    <span className="fo-label">Justificación esperada (para la clave)</span>
                    <textarea rows={2} maxLength={4000} value={respuestaJustificacion} onChange={(e) => setRespuestaJustificacion(e.target.value)} className="fo-input w-full" />
                  </label>
                </>
              ) : null}
            </div>
          ) : null}
        </fieldset>
      ) : null}

      {tipo === "DESARROLLO" ? (
        <div className="grid gap-3">
          <label>
            <span className="fo-label">Respuesta esperada (para la clave, opcional)</span>
            <textarea rows={3} maxLength={4000} value={respuestaEsperada} onChange={(e) => setRespuestaEsperada(e.target.value)} className="fo-input w-full" />
          </label>
          <label className="max-w-[12rem]">
            <span className="fo-label">Renglones para responder</span>
            <input type="number" min={1} max={MAX_RENGLONES} value={renglones} onChange={(e) => setRenglones(e.target.value)} className="fo-input w-full" />
          </label>
        </div>
      ) : null}

      <label>
        <span className="fo-label">Temas (opcional, para buscarla después)</span>
        <input maxLength={500} value={temas} onChange={(e) => setTemas(e.target.value)} placeholder="luz, sombras" className="fo-input w-full" />
      </label>

      <fieldset className="space-y-2">
        <legend className="fo-label">Material para responderla (opcional)</legend>
        {grupos.length === 0 ? (
          <p className="text-sm text-[var(--fo-muted)]">La planificación todavía no tiene material cargado.</p>
        ) : (
          grupos.map((g) => (
            <div key={g.clave} className="space-y-1">
              <p className="text-xs uppercase tracking-wide text-[var(--fo-muted)]">{g.titulo}</p>
              {g.materiales.map((m) => {
                const elegido = m.id in materiales;
                return (
                  <div key={m.id} className="flex flex-wrap items-center gap-2 text-sm">
                    <label className="flex min-w-[12rem] flex-1 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={elegido}
                        onChange={(e) =>
                          setMateriales((xs) => {
                            const copia = { ...xs };
                            if (e.target.checked) copia[m.id] = "";
                            else delete copia[m.id];
                            return copia;
                          })
                        }
                      />
                      {m.titulo}
                    </label>
                    {elegido ? (
                      <input
                        aria-label={`Dónde está la respuesta en ${m.titulo}`}
                        placeholder="Dónde está la respuesta (pág. 12, minuto 3…)"
                        maxLength={300}
                        value={materiales[m.id]}
                        onChange={(e) => setMateriales((xs) => ({ ...xs, [m.id]: e.target.value }))}
                        className="fo-input min-w-[14rem] flex-1 py-1 text-sm"
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
          ))
        )}
      </fieldset>

      <div className="flex flex-wrap items-center gap-2">
        <button className="fo-btn fo-btn-primary text-sm" disabled={pendiente}>
          {pendiente ? "Guardando…" : inicial ? "Guardar consigna" : "Guardar en el banco"}
        </button>
        {alCancelar ? (
          <button type="button" className="fo-btn fo-btn-ghost text-sm" onClick={alCancelar}>
            Cancelar
          </button>
        ) : null}
      </div>
      <MensajeError error={error} />
    </form>
  );
}

/** Acciones de una fila del banco: editar, archivar o desarchivar, y borrar (si no la usa ningún documento, el servidor avisa). */
export function AccionesConsigna({ pid, id, archivada, usos }: { pid: string; id: string; archivada: boolean; usos: number }) {
  const { pendiente, error, correr } = useAccion();
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1">
        <Link href={`/registro-docente/planificaciones/${pid}/consignas/${id}`} className={BTN}>
          Editar
        </Link>
        <button type="button" className={BTN} disabled={pendiente} onClick={() => correr(() => archivarConsignaAction(pid, id, !archivada))}>
          {archivada ? "Desarchivar" : "Archivar"}
        </button>
        {usos > 0 ? (
          <span className="text-xs text-[var(--fo-muted)]">En uso: para borrarla, sacala de sus documentos.</span>
        ) : (
          <BotonBorrar pregunta="¿Borrar esta consigna del banco?" pendiente={pendiente} onConfirmar={() => correr(() => borrarConsignaAction(pid, id))} />
        )}
      </div>
      <MensajeError error={error} />
    </div>
  );
}
