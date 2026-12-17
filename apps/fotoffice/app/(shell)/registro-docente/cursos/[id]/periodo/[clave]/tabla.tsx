"use client";

import { useState } from "react";
import { Avatar } from "@/components/docente";
import { claseDeNota, estadoDeNota } from "@/lib/registro-docente/ui";
import { ESPECIALES_PERIODO, ESPECIAL_PERIODO_ETIQUETA, formatearNota, valorParaMiEscuela, type EspecialPeriodo } from "@/lib/registro-docente/notas";
import type { Redondeo } from "@/lib/registro-docente/reglas";
import { guardarNotaPeriodoAction, marcarPasadaAction } from "../../../../actions";

export type FilaTablaPeriodo = {
  estudianteId: string;
  nombre: string;
  baja: boolean;
  ppi: boolean;
  /** Columnas de detalle (promedio por tipo, o notas de cada período para la final). */
  detalle: string[];
  pendientes: number;
  sugerida: number | null;
  final: number | null;
  especial: EspecialPeriodo | null;
  motivo: string | null;
  pasada: boolean;
  aprobacion: number;
  redondeo: Redondeo;
};

type Estado = "guardando" | "ok" | { error: string } | undefined;

export function TablaPeriodo({
  cursoId,
  periodo,
  columnasDetalle,
  filas,
  conMiEscuela,
  puedeEditar,
}: {
  cursoId: string;
  periodo: string;
  columnasDetalle: string[];
  filas: FilaTablaPeriodo[];
  conMiEscuela: boolean;
  puedeEditar: boolean;
}) {
  return (
    <div className="overflow-x-auto rounded-[var(--doc-radio-tarjeta)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)]">
      <table className="w-full text-sm">
        <thead className="text-left text-[11px] font-semibold uppercase tracking-wide text-[var(--doc-texto-2)]">
          <tr>
            <th className="sticky left-0 z-10 min-w-48 bg-[var(--doc-superficie)] px-3 py-2.5">Estudiante</th>
            {columnasDetalle.map((c) => (
              <th key={c} className="px-2 py-2.5">
                {c}
              </th>
            ))}
            <th className="px-2 py-2.5">Sugerida</th>
            <th className="px-2 py-2.5">Nota final</th>
            <th className="px-2 py-2.5">Motivo del cambio</th>
            {conMiEscuela ? <th className="px-2 py-2.5">Mi Escuela</th> : null}
            {conMiEscuela ? <th className="px-2 py-2.5">Pasada</th> : null}
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            // La clave incluye lo guardado: si el servidor trae otra nota (por ejemplo, «poner la sugerida»), la fila arranca de nuevo.
            <Fila key={`${f.estudianteId}:${f.final ?? ""}:${f.especial ?? ""}:${f.pasada}`} f={f} cursoId={cursoId} periodo={periodo} conMiEscuela={conMiEscuela} puedeEditar={puedeEditar} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Fila({ f, cursoId, periodo, conMiEscuela, puedeEditar }: { f: FilaTablaPeriodo; cursoId: string; periodo: string; conMiEscuela: boolean; puedeEditar: boolean }) {
  const [final, setFinal] = useState(f.final === null ? "" : formatearNota(f.final));
  const [especial, setEspecial] = useState<string>(f.especial ?? "");
  const [motivo, setMotivo] = useState(f.motivo ?? "");
  const [pasada, setPasada] = useState(f.pasada);
  const [estado, setEstado] = useState<Estado>();
  const [guardado, setGuardado] = useState({ final, especial, motivo });

  const numero = final.trim() ? Number(final.replace(",", ".")) : null;
  const valorOficial = valorParaMiEscuela(
    { final: numero !== null && Number.isFinite(numero) ? numero : null, especial: (especial || null) as EspecialPeriodo | null },
    { redondeo: f.redondeo },
  );
  const estadoFinal = especial ? null : estadoDeNota(numero, f.aprobacion);
  const estadoSugerida = estadoDeNota(f.sugerida, f.aprobacion);
  const cambiada = !especial && numero !== null && f.sugerida !== null && Math.abs(numero - f.sugerida) > 0.001;

  function guardar(siguiente?: Partial<{ final: string; especial: string; motivo: string }>) {
    const v = { final, especial, motivo, ...siguiente };
    if (v.final === guardado.final && v.especial === guardado.especial && v.motivo === guardado.motivo) return;
    setEstado("guardando");
    guardarNotaPeriodoAction({ cursoId, estudianteId: f.estudianteId, periodo, final: v.final, especial: v.especial, motivo: v.motivo, sugerida: f.sugerida })
      .then((r) => {
        if (r.ok) {
          setGuardado(v);
          setEstado("ok");
        } else setEstado({ error: r.error });
      })
      .catch(() => setEstado({ error: "Sin conexión: no se guardó." }));
  }

  const error = typeof estado === "object" ? estado.error : null;
  return (
    <tr className={`border-t border-dashed border-[var(--doc-borde)] ${f.baja ? "bg-[var(--doc-barra)] text-[var(--doc-texto-2)]" : ""}`}>
      <th scope="row" className={`sticky left-0 z-10 px-3 py-1.5 text-left font-normal ${f.baja ? "bg-[var(--doc-barra)]" : "bg-[var(--doc-superficie)]"}`}>
        <span className="flex items-center gap-2">
          <Avatar nombre={f.nombre} />
          <span className="min-w-0">
            {f.nombre}
            {f.ppi ? <span className="ml-1.5 rounded-[var(--doc-radio-etiqueta)] bg-[var(--doc-info-suave)] px-1.5 text-[11px] font-semibold text-[var(--doc-info)]">PPI</span> : null}
            {f.pendientes ? <span className="block text-xs text-[var(--doc-aviso)]">{f.pendientes} {f.pendientes === 1 ? "evaluación pendiente" : "evaluaciones pendientes"}</span> : null}
          </span>
        </span>
      </th>
      {f.detalle.map((d, i) => (
        <td key={i} className="px-2 py-1.5 text-[var(--doc-texto-2)]">
          {d}
        </td>
      ))}
      <td className="px-2 py-1.5">
        {f.sugerida === null ? (
          "—"
        ) : (
          <span className={`inline-block rounded-[var(--doc-radio-etiqueta)] px-2 py-0.5 font-semibold ${claseDeNota(estadoSugerida)}`} title={estadoSugerida === "desaprobada" ? "Desaprobada" : undefined}>
            {formatearNota(f.sugerida)}
            {estadoSugerida === "desaprobada" ? <span className="sr-only"> (desaprobada)</span> : null}
          </span>
        )}
      </td>
      <td className="p-1">
        <div className="flex gap-1">
          <input
            value={final}
            disabled={!puedeEditar || Boolean(especial)}
            onChange={(e) => setFinal(e.target.value)}
            onBlur={() => guardar()}
            onKeyDown={(e) => e.key === "Enter" && guardar()}
            inputMode="decimal"
            placeholder={f.sugerida === null ? "" : formatearNota(f.sugerida)}
            aria-label={`Nota final de ${f.nombre}${estadoFinal === "desaprobada" ? " (desaprobada)" : ""}`}
            title={error ?? (estadoFinal === "desaprobada" ? "Desaprobada" : undefined)}
            className={`min-h-10 w-16 rounded-[var(--doc-radio-campo)] border px-2 py-1 text-center font-semibold sm:min-h-0 ${error ? "border-[var(--doc-peligro)]" : estado === "ok" ? "border-[var(--doc-primario-claro)]" : "border-[var(--doc-borde-campo)]"} ${claseDeNota(estadoFinal) || "bg-transparent text-[var(--doc-texto)]"}`}
          />
          {puedeEditar && f.sugerida !== null && !final && !especial ? (
            <button
              type="button"
              className="min-h-10 min-w-10 rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde-campo)] px-2 text-xs text-[var(--doc-texto-boton)] hover:bg-[var(--doc-barra)] sm:min-h-0 sm:min-w-0"
              title="Poner la sugerida"
              onClick={() => {
                const s = formatearNota(f.sugerida!);
                setFinal(s);
                guardar({ final: s });
              }}
            >
              ←
            </button>
          ) : null}
          <select
            value={especial}
            disabled={!puedeEditar}
            onChange={(e) => {
              setEspecial(e.target.value);
              guardar({ especial: e.target.value });
            }}
            aria-label={`Valor especial de ${f.nombre}`}
            className="min-h-10 rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde-campo)] bg-[var(--doc-superficie)] px-1 py-1 text-xs text-[var(--doc-texto-boton)] sm:min-h-0"
          >
            <option value="">Nota</option>
            {ESPECIALES_PERIODO.map((e) => (
              <option key={e} value={e}>
                {ESPECIAL_PERIODO_ETIQUETA[e]}
              </option>
            ))}
          </select>
        </div>
        {error ? <span className="block text-xs text-[var(--doc-peligro)]">{error}</span> : null}
      </td>
      <td className="p-1">
        <input
          value={motivo}
          disabled={!puedeEditar}
          onChange={(e) => setMotivo(e.target.value)}
          onBlur={() => guardar()}
          maxLength={300}
          placeholder={cambiada ? "¿Por qué la cambiaste?" : ""}
          aria-label={`Motivo de ${f.nombre}`}
          className={`min-h-10 w-44 rounded-[var(--doc-radio-campo)] border bg-[var(--doc-superficie)] px-2 py-1 text-[var(--doc-texto)] sm:min-h-0 ${cambiada && !motivo ? "border-[var(--doc-aviso-claro)]" : "border-[var(--doc-borde-campo)]"}`}
        />
      </td>
      {conMiEscuela ? <td className="px-2 py-1.5 text-base font-semibold">{valorOficial || "—"}</td> : null}
      {conMiEscuela ? (
        <td className="px-2 py-1.5 text-center">
          <label className="inline-flex size-10 cursor-pointer items-center justify-center sm:size-auto">
          <input
            type="checkbox"
            checked={pasada}
            disabled={!puedeEditar || !valorOficial || (!guardado.final && !guardado.especial)}
            onChange={(e) => {
              const marcada = e.target.checked;
              setPasada(marcada);
              marcarPasadaAction({ cursoId, estudianteId: f.estudianteId, periodo, pasada: marcada }).catch(() => setPasada(!marcada));
            }}
            aria-label={`Ya la pasé a Mi Escuela: ${f.nombre}`}
            className="size-5 sm:size-auto"
          />
          </label>
        </td>
      ) : null}
    </tr>
  );
}
