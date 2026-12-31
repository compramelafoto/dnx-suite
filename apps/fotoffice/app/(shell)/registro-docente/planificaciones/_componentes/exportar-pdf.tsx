"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Download, FileDown, Lock } from "lucide-react";
import { Boton, claseBoton } from "@/components/docente/boton";
import {
  CLAVE_GUARDADO_EXPORTAR,
  ESTILOS_EXPORTAR,
  INFO_ESTILO,
  INFO_SECCION,
  NOMBRE_GRUPO,
  SECCIONES_EXPORTAR,
  opcionesAParametros,
  opcionesGuardadas,
  opcionesPorDefecto,
  seccionesCompletas,
  seccionesPorDefecto,
  seccionesSoloTitulos,
  type EstiloExportar,
  type GrupoSeccion,
  type OpcionesExportar,
  type SeccionExportar,
  type SeccionesExportar,
} from "@/lib/registro-docente/exportar-opciones";

const ERROR_RED = "No pudimos armar el PDF. Probá de nuevo en un rato.";
const GRUPOS: GrupoSeccion[] = ["documento", "unidad", "clase", "materiales"];

/** Qué secciones tienen algo cargado en esta planificación (las vacías se marcan igual, pero avisan). */
export type SeccionesConContenido = Partial<Record<SeccionExportar, boolean>>;

function leerGuardado(): OpcionesExportar {
  try {
    return opcionesGuardadas(window.localStorage.getItem(CLAVE_GUARDADO_EXPORTAR));
  } catch {
    return opcionesPorDefecto();
  }
}

function guardar(o: OpcionesExportar) {
  try {
    window.localStorage.setItem(CLAVE_GUARDADO_EXPORTAR, JSON.stringify(o));
  } catch {
    // Navegador sin almacenamiento (modo privado): se exporta igual, sólo que no se recuerda.
  }
}

/**
 * «Exportar a PDF»: abre un diálogo donde la docente elige el estilo del documento (con una miniatura
 * de cada uno) y qué secciones incluir. Recuerda la última elección en este navegador.
 */
export function ExportarPdf({ href, conContenido = {} }: { href: string; conContenido?: SeccionesConContenido }) {
  const [abierto, setAbierto] = useState(false);
  const [opciones, setOpciones] = useState<OpcionesExportar>(opcionesPorDefecto);
  const [armando, setArmando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogo = useRef<HTMLDialogElement>(null);
  const idTitulo = useId();

  useEffect(() => {
    const el = dialogo.current;
    if (!abierto || !el) return;
    if (typeof el.showModal === "function" && !el.open) el.showModal();
  }, [abierto]);

  function abrir() {
    setOpciones(leerGuardado());
    setError(null);
    setAbierto(true);
  }

  function cerrar() {
    if (armando) return;
    dialogo.current?.close?.();
    setAbierto(false);
  }

  function elegirEstilo(estilo: EstiloExportar) {
    setOpciones((o) => ({ ...o, estilo }));
  }

  function marcar(s: SeccionExportar, valor: boolean) {
    setOpciones((o) => ({ ...o, secciones: { ...o.secciones, [s]: valor } }));
  }

  function atajo(secciones: SeccionesExportar) {
    setOpciones((o) => ({ ...o, secciones }));
  }

  async function descargar() {
    setArmando(true);
    setError(null);
    guardar(opciones);
    try {
      const p = opcionesAParametros(opciones);
      p.set("formato", "json");
      const res = await fetch(`${href}${href.includes("?") ? "&" : "?"}${p.toString()}`, { cache: "no-store" });
      const datos = (await res.json()) as { ok: boolean; url?: string; error?: string };
      if (datos.ok && datos.url) {
        dialogo.current?.close?.();
        setAbierto(false);
        window.location.assign(datos.url);
      } else {
        setError(datos.error || ERROR_RED);
      }
    } catch {
      setError(ERROR_RED);
    } finally {
      setArmando(false);
    }
  }

  return (
    <>
      <button type="button" className={claseBoton("secundario")} onClick={abrir}>
        <Download aria-hidden className="size-4 shrink-0" />
        Exportar a PDF
      </button>

      {abierto ? (
        <dialog
          ref={dialogo}
          aria-labelledby={idTitulo}
          onCancel={(e) => {
            e.preventDefault();
            cerrar();
          }}
          className="m-auto max-h-[calc(100dvh-32px)] w-[min(760px,calc(100vw-24px))] overflow-y-auto rounded-[var(--doc-radio-tarjeta)] border-0 bg-[var(--doc-fondo)] p-0 text-[var(--doc-texto)] shadow-[var(--doc-sombra-dialogo)] backdrop:bg-black/40"
        >
          <div className="flex items-start gap-3 border-b border-[var(--doc-borde)] bg-[var(--doc-superficie)] px-5 py-4">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[var(--doc-primario-suave)] text-[var(--doc-primario)]">
              <FileDown aria-hidden className="size-5" />
            </div>
            <div>
              <h2 id={idTitulo} className="text-[15px] font-bold">
                Exportar la planificación a PDF
              </h2>
              <p className="mt-0.5 text-[12.5px] text-[var(--doc-texto-2)]">Elegí cómo se ve y qué partes van. La próxima vez te lo dejamos igual.</p>
            </div>
          </div>

          <PanelExportar opciones={opciones} conContenido={conContenido} onEstilo={elegirEstilo} onMarcar={marcar} onAtajo={atajo} />

          <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--doc-borde)] bg-[var(--doc-superficie)] px-5 py-3">
            {error ? (
              <span role="alert" className="mr-auto text-xs text-[var(--doc-peligro)]">
                {error}
              </span>
            ) : null}
            <Boton variante="secundario" disabled={armando} onClick={cerrar}>
              Cancelar
            </Boton>
            <Boton variante="primario" icono={Download} disabled={armando} onClick={descargar}>
              {armando ? "Armando el PDF…" : "Descargar PDF"}
            </Boton>
          </div>
        </dialog>
      ) : null}
    </>
  );
}

/** Contenido del diálogo: estilos con miniatura y casillas por sección. */
export function PanelExportar({
  opciones,
  conContenido = {},
  onEstilo,
  onMarcar,
  onAtajo,
}: {
  opciones: OpcionesExportar;
  conContenido?: SeccionesConContenido;
  onEstilo: (e: EstiloExportar) => void;
  onMarcar: (s: SeccionExportar, valor: boolean) => void;
  onAtajo: (s: SeccionesExportar) => void;
}) {
  const s = opciones.secciones;
  const iguales = (a: SeccionesExportar) => SECCIONES_EXPORTAR.every((k) => a[k] === s[k]);
  return (
      <div className="space-y-5 px-5 py-4">
        <fieldset>
          <legend className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[var(--doc-texto-2)]">1 · Estilo del documento</legend>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {ESTILOS_EXPORTAR.map((e) => {
              const elegido = opciones.estilo === e;
              return (
                <label
                  key={e}
                  data-estilo={e}
                  className={`flex cursor-pointer flex-col gap-2 rounded-[14px] border bg-[var(--doc-superficie)] p-2.5 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--doc-primario-claro)] ${
                    elegido ? "border-[var(--doc-primario)] ring-1 ring-[var(--doc-primario)]" : "border-[var(--doc-borde)] hover:border-[var(--doc-borde-campo)]"
                  }`}
                >
                  <input type="radio" name="estilo-pdf" value={e} checked={elegido} onChange={() => onEstilo(e)} className="sr-only" />
                  <Miniatura estilo={e} secciones={s} />
                  <span className="text-[12.5px] font-semibold leading-tight">{INFO_ESTILO[e].nombre}</span>
                  <span className="text-[11px] leading-snug text-[var(--doc-texto-2)]">{INFO_ESTILO[e].descripcion}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[var(--doc-texto-2)]">2 · Qué incluir</legend>
          <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Atajos">
            {(
              [
                ["Sólo títulos de unidades y clases", seccionesSoloTitulos()],
                ["Lo de siempre", seccionesPorDefecto()],
                ["Todo", seccionesCompletas()],
              ] as const
            ).map(([nombre, valor]) => (
              <button
                key={nombre}
                type="button"
                aria-pressed={iguales(valor)}
                onClick={() => onAtajo(valor)}
                className={`rounded-[var(--doc-radio-etiqueta)] border px-3 py-1 text-[12px] font-semibold transition-colors ${
                  iguales(valor)
                    ? "border-[var(--doc-primario)] bg-[var(--doc-primario-suave)] text-[var(--doc-primario)]"
                    : "border-[var(--doc-borde-campo)] bg-[var(--doc-superficie)] text-[var(--doc-texto-boton)] hover:bg-[var(--doc-barra)]"
                }`}
              >
                {nombre}
              </button>
            ))}
          </div>
          <p className="mb-2.5 text-[11.5px] text-[var(--doc-texto-2)]">Los títulos de las unidades y de las clases van siempre.</p>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {GRUPOS.map((g) => (
              <div key={g} className="rounded-[14px] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] p-3">
                <p className="mb-1.5 text-[12px] font-bold">{NOMBRE_GRUPO[g]}</p>
                <ul className="space-y-1.5">
                  {SECCIONES_EXPORTAR.filter((k) => INFO_SECCION[k].grupo === g).map((k) => {
                    const info = INFO_SECCION[k];
                    const vacia = conContenido[k] === false;
                    return (
                      <li key={k}>
                        <label className="flex cursor-pointer items-start gap-2 text-[12.5px]">
                          <input
                            type="checkbox"
                            name={`incluir-${k}`}
                            checked={s[k]}
                            onChange={(ev) => onMarcar(k, ev.target.checked)}
                            className="mt-0.5 size-4 shrink-0 accent-[var(--doc-primario)]"
                          />
                          <span>
                            <span className={`font-semibold ${k === "notasPrivadas" ? "text-[var(--doc-peligro)]" : ""}`}>
                              {k === "notasPrivadas" ? <Lock aria-hidden className="mr-1 inline size-3 align-[-1px]" /> : null}
                              {info.nombre}
                            </span>
                            <span className="block text-[11px] leading-snug text-[var(--doc-texto-2)]">
                              {info.ayuda}
                              {vacia ? " Esta planificación todavía no tiene." : ""}
                            </span>
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </fieldset>
      </div>
  );
}

/** Renglones de relleno de la miniatura. */
function Renglones({ n, color, alto = 2, gap = 2 }: { n: number; color: string; alto?: number; gap?: number }) {
  return (
    <span className="flex flex-col" style={{ gap }}>
      {Array.from({ length: n }, (_, i) => (
        <span key={i} style={{ height: alto, background: color, width: i === n - 1 ? "62%" : "100%", borderRadius: 1 }} />
      ))}
    </span>
  );
}

/**
 * Miniatura de una hoja de clase en cada estilo. Cambia con las casillas: así se ve de un vistazo
 * qué entra en el documento.
 */
export function Miniatura({ estilo, secciones: s }: { estilo: EstiloExportar; secciones: SeccionesExportar }) {
  const algoDeClase = s.temas || s.tarea || s.paraTraer || s.tpModelo || s.materiales || s.notasPrivadas;
  const base = "relative block aspect-[210/297] w-full overflow-hidden rounded-[6px] border";

  if (estilo === "calido") {
    return (
      <span aria-hidden className={`${base} border-[#efe7da] bg-[#fbf8f3]`}>
        <span className="absolute inset-x-0 top-0 h-[4px] bg-[#0f766e]" />
        <span className="flex flex-col gap-[5px] px-[9%] pt-[14%]">
          <span className="h-[7px] w-[46%] rounded-full bg-[#ccfbf1]" />
          <span className="h-[5px] w-[78%] rounded-[2px] bg-[#1f2937]" />
          <span className="h-[2px] w-[18%] bg-[#0f766e]" />
          {s.temas || !algoDeClase ? <Renglones n={algoDeClase ? 3 : 6} color="#d6d3d1" /> : null}
          {s.tarea ? <Renglones n={2} color="#d6d3d1" /> : null}
          {s.paraTraer ? <span className="h-[14px] rounded-[4px] border-l-2 border-[#b45309] bg-[#fef3c7]" /> : null}
          {s.tpModelo ? <span className="h-[14px] rounded-[4px] border-l-2 border-[#be123c] bg-[#ffe4e6]" /> : null}
          {s.materiales ? <Renglones n={2} color="#99f6e4" /> : null}
        </span>
      </span>
    );
  }
  if (estilo === "clasico") {
    return (
      <span aria-hidden className={`${base} border-[#e5e7eb] bg-white`}>
        <span className="absolute inset-y-0 left-[11%] w-px bg-[#dc2626]" />
        <span className="absolute inset-x-0 top-[7%] h-px bg-[#93c5fd]" />
        <span className="flex flex-col items-center gap-[5px] pl-[17%] pr-[8%] pt-[15%]">
          <span className="h-[6px] w-[70%] rounded-[1px] bg-[#1e3a8a]" />
          <span className="h-px w-[40%] bg-[#dc2626]" />
          <span className="-mt-[3px] h-px w-[40%] bg-[#dc2626]" />
          <span className="flex w-full flex-col gap-[4px]">
            {s.temas || !algoDeClase ? <Renglones n={algoDeClase ? 3 : 6} color="#9ca3af" alto={1.5} gap={3} /> : null}
            {s.tarea ? <Renglones n={2} color="#9ca3af" alto={1.5} gap={3} /> : null}
            {s.paraTraer ? <span className="h-[13px] rounded-[2px] border border-[#1e3a8a]" /> : null}
            {s.tpModelo ? <span className="h-[13px] rounded-[2px] border border-[#1e3a8a]" /> : null}
            {s.materiales ? <Renglones n={2} color="#9ca3af" alto={1.5} gap={3} /> : null}
          </span>
        </span>
      </span>
    );
  }
  if (estilo === "minimalista") {
    return (
      <span aria-hidden className={`${base} border-[#e5e7eb] bg-white`}>
        <span className="flex flex-col gap-[6px] px-[12%] pt-[16%]">
          <span className="h-[2px] w-[32%] bg-[#6b7280]" />
          <span className="h-[5px] w-[70%] bg-[#111]" />
          <span className="h-px w-full bg-[#111]" />
          {[s.temas || !algoDeClase, s.tarea, s.paraTraer, s.tpModelo, s.materiales].filter(Boolean).map((_, i) => (
            <span key={i} className="flex flex-col gap-[3px]">
              <span className="h-px w-full bg-[#111]" />
              <span className="h-[2px] w-[22%] bg-[#111]" />
              <Renglones n={2} color="#bdbdbd" alto={1.5} />
            </span>
          ))}
        </span>
      </span>
    );
  }
  // Compacto: varias clases seguidas en la misma hoja.
  return (
    <span aria-hidden className={`${base} border-[#e5e7eb] bg-white`}>
      <span className="absolute inset-x-[7%] top-[4%] h-px bg-[#cbd5e1]" />
      <span className="flex flex-col gap-[3px] px-[7%] pt-[8%]">
        {s.portada ? <span className="h-[5px] w-[58%] bg-[#111827]" /> : null}
        <span className="h-[4px] w-full bg-[#f1f5f9]" />
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="flex flex-col gap-[2px]">
            <span className="h-px w-full bg-[#cbd5e1]" />
            <span className="h-[3px] w-[48%] bg-[#334155]" />
            {algoDeClase ? (
              <span className="flex gap-[3px]">
                <span className="h-[2px] w-[22%] bg-[#64748b]" />
                <span className="flex-1">
                  <Renglones n={s.temas && s.tarea ? 2 : 1} color="#cbd5e1" alto={1.5} gap={1.5} />
                </span>
              </span>
            ) : null}
          </span>
        ))}
      </span>
    </span>
  );
}
