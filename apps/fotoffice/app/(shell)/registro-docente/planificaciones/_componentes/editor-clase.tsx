"use client";

import { useRef, useState } from "react";
import { Plus, Save, X } from "lucide-react";
import { Boton } from "@/components/docente/boton";
import { BotonIcono } from "@/components/docente/boton-icono";
import type { TpModelo } from "@/lib/registro-docente/planificacion";
import { AYUDA_CAMPO, CAMPO, CASILLA, ETIQUETA_CAMPO, FILA_CASILLA } from "../../_componentes/campos";
import { guardarClaseAction } from "../planificacion-actions";
import { EstadoGuardado, useAutoguardado } from "./autoguardado";

const MAX_CONSIGNAS = 10;

/** Bloque del formulario con la forma de Tarjeta del kit (un <fieldset> para poder deshabilitarlo entero). */
const BLOQUE = "grid gap-3 rounded-[var(--doc-radio-tarjeta)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] p-4";
const LEYENDA = "px-1 text-[14.5px] font-bold text-[var(--doc-texto)]";

type Consigna = { texto: string; peso: string };
export type ClaseEditable = { id: string; unidadId: string; titulo: string; temas: string; tarea: string | null; paraTraer: string | null; tpModelo: TpModelo | null; notasPrivadas: string | null };

function pesoEntero(v: string): number {
  const n = Number(v);
  return Number.isInteger(n) ? n : NaN;
}

type Valores = { titulo: string; temas: string; tarea: string; paraTraer: string; notas: string; conTp: boolean; tpTitulo: string; consignas: Consigna[] };

/** Lo que se manda al servidor, o el motivo por el que todavía no se puede guardar. */
type DatosClase = Parameters<typeof guardarClaseAction>[3];

/**
 * Lo que se manda al servidor. Si el único problema es un TP a medio armar, `parcial` trae el resto
 * de la clase para guardarlo igual (con el TP que ya estaba guardado).
 */
function armarClase(v: Valores): { ok: true; datos: DatosClase } | { ok: false; error: string; parcial?: Omit<DatosClase, "tpModelo"> } {
  if (!v.titulo.trim()) return { ok: false, error: "la clase necesita un título." };
  const resto = { titulo: v.titulo, temas: v.temas, tarea: v.tarea || null, paraTraer: v.paraTraer || null, notasPrivadas: v.notas || null };
  let tpModelo: TpModelo | null = null;
  if (v.conTp) {
    const suma = v.consignas.reduce((s, c) => s + (Number.isFinite(pesoEntero(c.peso)) ? pesoEntero(c.peso) : 0), 0);
    let problema: string | null = null;
    if (!v.tpTitulo.trim() || v.consignas.some((c) => !c.texto.trim())) problema = "completá el título del TP y el texto de cada consigna.";
    else if (suma !== 100) problema = `los pesos del TP tienen que sumar 100 % (ahora suman ${suma} %).`;
    if (problema) return { ok: false, error: `el TP (el resto de la clase sí se guardó): ${problema}`, parcial: resto };
    tpModelo = { titulo: v.tpTitulo, consignas: v.consignas.map((c) => ({ texto: c.texto, peso: pesoEntero(c.peso) })) };
  }
  return { ok: true, datos: { ...resto, tpModelo } };
}

/**
 * Temas, tarea, TP modelo (con la suma de los pesos en vivo) y notas privadas de una clase.
 * Se guarda sola mientras se escribe; el botón sólo adelanta el guardado.
 */
export function EditorClase({ pid, clase, puedeEditar }: { pid: string; clase: ClaseEditable; puedeEditar: boolean }) {
  const [titulo, setTitulo] = useState(clase.titulo);
  const [temas, setTemas] = useState(clase.temas);
  const [tarea, setTarea] = useState(clase.tarea ?? "");
  const [paraTraer, setParaTraer] = useState(clase.paraTraer ?? "");
  const [notas, setNotas] = useState(clase.notasPrivadas ?? "");
  const [conTp, setConTp] = useState(clase.tpModelo !== null);
  const [tpTitulo, setTpTitulo] = useState(clase.tpModelo?.titulo ?? "");
  const [consignas, setConsignas] = useState<Consigna[]>(
    clase.tpModelo?.consignas.map((c) => ({ texto: c.texto, peso: String(c.peso) })) ?? [{ texto: "", peso: "100" }],
  );

  const suma = consignas.reduce((s, c) => s + (Number.isFinite(pesoEntero(c.peso)) ? pesoEntero(c.peso) : 0), 0);
  const tpGuardado = useRef<TpModelo | null>(clase.tpModelo);
  const valores: Valores = { titulo, temas, tarea, paraTraer, notas, conTp, tpTitulo, consignas };
  const { estado, error, guardarYa } = useAutoguardado(
    valores,
    async (v) => {
      const a = armarClase(v);
      if (a.ok) {
        const r = await guardarClaseAction(pid, clase.unidadId, clase.id, a.datos);
        if (r.ok) tpGuardado.current = a.datos.tpModelo;
        return r;
      }
      if (!a.parcial) return a;
      const r = await guardarClaseAction(pid, clase.unidadId, clase.id, { ...a.parcial, tpModelo: tpGuardado.current });
      return r.ok ? { ok: false as const, error: a.error } : r;
    },
    puedeEditar,
  );

  function cambiarConsigna(i: number, campo: keyof Consigna, valor: string) {
    setConsignas((xs) => xs.map((c, k) => (k === i ? { ...c, [campo]: valor } : c)));
  }

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    void guardarYa();
  }

  const soloLectura = !puedeEditar;

  return (
    <form onSubmit={enviar} className="space-y-4">
      <fieldset disabled={soloLectura} className={BLOQUE}>
        <label>
          <span className={ETIQUETA_CAMPO}>Título</span>
          <input required maxLength={160} value={titulo} onChange={(e) => setTitulo(e.target.value)} className={CAMPO} />
        </label>
        <label>
          <span className={ETIQUETA_CAMPO}>Temas</span>
          <textarea rows={4} maxLength={8000} value={temas} onChange={(e) => setTemas(e.target.value)} placeholder="Qué se da en esta clase." className={CAMPO} />
        </label>
      </fieldset>

      <fieldset disabled={soloLectura} className={BLOQUE}>
        <legend className={LEYENDA}>Para los alumnos</legend>
        <label>
          <span className={ETIQUETA_CAMPO}>Tarea (opcional)</span>
          <textarea rows={3} maxLength={8000} value={tarea} onChange={(e) => setTarea(e.target.value)} className={CAMPO} />
        </label>
        <label>
          <span className={ETIQUETA_CAMPO}>Materiales para traer a clase</span>
          <textarea rows={2} maxLength={2000} value={paraTraer} onChange={(e) => setParaTraer(e.target.value)} className={CAMPO} />
          <span className={`mt-1 block ${AYUDA_CAMPO}`}>Lo que cada estudiante tiene que llevar (se les avisa en su panel desde la clase anterior)</span>
        </label>
        <label className={`${FILA_CASILLA} text-[var(--doc-texto)]`}>
          <input type="checkbox" checked={conTp} onChange={(e) => setConTp(e.target.checked)} className={CASILLA} />
          Esta clase tiene un TP modelo
        </label>
        {conTp ? (
          <div className="grid gap-3 rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde-campo)] p-3">
            <label>
              <span className={ETIQUETA_CAMPO}>Título del TP</span>
              <input required maxLength={160} value={tpTitulo} onChange={(e) => setTpTitulo(e.target.value)} className={CAMPO} />
            </label>
            {consignas.map((c, i) => (
              <div key={i} className="grid gap-2 sm:grid-cols-[1fr_7rem_auto] sm:items-end">
                <label>
                  <span className={ETIQUETA_CAMPO}>Consigna {i + 1}</span>
                  <textarea rows={2} required maxLength={4000} value={c.texto} onChange={(e) => cambiarConsigna(i, "texto", e.target.value)} className={CAMPO} />
                </label>
                <label>
                  <span className={ETIQUETA_CAMPO}>Peso (%)</span>
                  <input
                    type="number"
                    required
                    min={1}
                    max={100}
                    step={1}
                    inputMode="numeric"
                    value={c.peso}
                    onChange={(e) => cambiarConsigna(i, "peso", e.target.value)}
                    className={CAMPO}
                  />
                </label>
                <BotonIcono
                  icono={X}
                  etiqueta={`Quitar la consigna ${i + 1}`}
                  disabled={consignas.length === 1}
                  onClick={() => setConsignas((xs) => xs.filter((_, k) => k !== i))}
                />
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Boton
                variante="secundario"
                icono={Plus}
                disabled={consignas.length >= MAX_CONSIGNAS}
                onClick={() => setConsignas((xs) => [...xs, { texto: "", peso: "" }])}
              >
                Agregar consigna
              </Boton>
              <p aria-live="polite" className={`text-sm font-medium ${suma === 100 ? "text-[var(--doc-primario)]" : "text-[var(--doc-peligro)]"}`}>
                Suman {suma} %{suma === 100 ? "" : " (tienen que sumar 100 %)"}
              </p>
            </div>
          </div>
        ) : null}
      </fieldset>

      <fieldset disabled={soloLectura} className="grid gap-2 rounded-[var(--doc-radio-tarjeta)] border border-dashed border-[var(--doc-borde-campo)] bg-[var(--doc-superficie)] p-4">
        <label>
          <span className={ETIQUETA_CAMPO}>Mis notas (sólo vos las ves)</span>
          <textarea
            rows={3}
            maxLength={8000}
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
            placeholder="Recordatorios para vos: qué funcionó, qué cambiar, qué llevar."
            className={CAMPO}
          />
        </label>
        <p className={AYUDA_CAMPO}>Sólo vos las ves: no se publican en la biblioteca.</p>
      </fieldset>

      {puedeEditar ? (
        <div className="flex flex-wrap items-center gap-3">
          <Boton type="submit" variante="secundario" icono={Save} disabled={estado === "guardando" || estado === "al-dia"}>
            Guardar ahora
          </Boton>
          <EstadoGuardado estado={estado} error={error} onReintentar={() => void guardarYa()} />
        </div>
      ) : null}
    </form>
  );
}
