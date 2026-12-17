"use client";

import { ClipboardList } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Avatar, Vacio } from "@/components/docente";
import { leerCelda } from "@/lib/registro-docente/notas";
import { claseDeNota, estadoDeCelda } from "@/lib/registro-docente/ui";
import { guardarCeldaAction } from "../../../actions";

export type ColumnaPlanilla = {
  id: string;
  titulo: string;
  subtitulo: string;
  notaMaxima: number;
  esRecuperatorio: boolean;
};
export type FilaPlanilla = {
  id: string;
  nombre: string;
  baja: boolean;
  ppi: boolean;
  /** Con cuánto aprueba este estudiante y sobre cuánto es la nota del curso (para pintar cada nota). */
  aprobacion: number;
  notaMaximaCurso: number;
  celdas: Record<string, string>;
};

type Estado = "guardando" | "ok" | { error: string };

/**
 * La planilla del curso como una hoja de cálculo: estudiantes en filas, evaluaciones en columnas.
 * Cada celda se guarda sola al salir de ella (o con Enter, que baja a la fila siguiente).
 */
export function Planilla({
  columnas,
  filas,
  puedeEditar,
}: {
  columnas: ColumnaPlanilla[];
  filas: FilaPlanilla[];
  puedeEditar: boolean;
}) {
  const [valores, setValores] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      filas.flatMap((f) =>
        columnas.map((c) => [`${f.id}:${c.id}`, f.celdas[c.id] ?? ""]),
      ),
    ),
  );
  const guardados = useRef<Record<string, string>>({ ...valores });
  const [estados, setEstados] = useState<Record<string, Estado>>({});
  const guardando = Object.values(estados).filter(
    (e) => e === "guardando",
  ).length;

  // Si quedan notas viajando, el navegador avisa antes de cerrar o cambiar de página.
  useEffect(() => {
    if (!guardando) return;
    const aviso = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", aviso);
    return () => window.removeEventListener("beforeunload", aviso);
  }, [guardando]);

  function guardar(estudianteId: string, col: ColumnaPlanilla) {
    const k = `${estudianteId}:${col.id}`;
    const texto = valores[k] ?? "";
    if (texto === guardados.current[k]) return;
    const leida = leerCelda(texto, col.notaMaxima);
    if (!leida.ok) {
      setEstados((s) => ({ ...s, [k]: { error: leida.error } }));
      return;
    }
    setEstados((s) => ({ ...s, [k]: "guardando" }));
    guardarCeldaAction({ evaluacionId: col.id, estudianteId, texto })
      .then((r) => {
        if (r.ok) {
          guardados.current[k] = texto;
          setEstados((s) => ({ ...s, [k]: "ok" }));
        } else {
          setEstados((s) => ({ ...s, [k]: { error: r.error } }));
        }
      })
      .catch(() =>
        setEstados((s) => ({
          ...s,
          [k]: { error: "Sin conexión: no se guardó. Probá de nuevo." },
        })),
      );
  }

  function bajar(fila: number, col: number) {
    const el = document.querySelector<HTMLInputElement>(
      `[data-celda="${fila + 1}:${col}"]`,
    );
    el?.focus();
    el?.select();
  }

  if (!columnas.length)
    return <Vacio icono={ClipboardList} titulo="Todavía no hay evaluaciones" texto="Creá la primera de este período en «Nueva evaluación», acá abajo." />;

  return (
    <div className="space-y-2">
      <p className="text-xs text-[var(--doc-texto-2)]" role="status">
        {guardando
          ? `Guardando ${guardando} ${guardando === 1 ? "nota" : "notas"}… no cierres la página.`
          : "Todo guardado."}
      </p>
      <div className="overflow-x-auto rounded-[var(--doc-radio-tarjeta)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)]">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] font-semibold uppercase tracking-wide text-[var(--doc-texto-2)]">
              <th className="sticky left-0 z-10 min-w-48 bg-[var(--doc-superficie)] px-3 py-2.5">
                Estudiante
              </th>
              {columnas.map((c) => (
                <th key={c.id} className="min-w-24 px-2 py-2.5 align-bottom">
                  <span className="block">{c.titulo}</span>
                  <span className="block text-[11px] font-normal normal-case tracking-normal text-[var(--doc-tenue)]">
                    {c.subtitulo}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filas.map((f, fi) => (
              <tr
                key={f.id}
                className={`border-t border-dashed border-[var(--doc-borde)] ${f.baja ? "text-[var(--doc-texto-2)]" : ""}`}
              >
                <th
                  scope="row"
                  className={`sticky left-0 z-10 px-3 py-1.5 text-left font-normal ${f.baja ? "bg-[var(--doc-barra)]" : "bg-[var(--doc-superficie)]"}`}
                >
                  <span className="flex items-center gap-2">
                    <Avatar nombre={f.nombre} />
                    <span className="min-w-0">{f.nombre}</span>
                    {f.ppi ? (
                      <span className="rounded-[var(--doc-radio-etiqueta)] bg-[var(--doc-info-suave)] px-1.5 text-[11px] font-semibold text-[var(--doc-info)]">
                        PPI
                      </span>
                    ) : null}
                  </span>
                </th>
                {columnas.map((c, ci) => {
                  const k = `${f.id}:${c.id}`;
                  const est = estados[k];
                  const error = typeof est === "object" ? est.error : null;
                  const estado = estadoDeCelda(valores[k] ?? "", c.notaMaxima, {
                    notaAprobacion: f.aprobacion,
                    notaMaxima: f.notaMaximaCurso,
                  });
                  return (
                    <td key={c.id} className="p-1">
                      <input
                        data-celda={`${fi}:${ci}`}
                        value={valores[k] ?? ""}
                        disabled={!puedeEditar}
                        onChange={(e) =>
                          setValores((v) => ({ ...v, [k]: e.target.value }))
                        }
                        onBlur={() => guardar(f.id, c)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            guardar(f.id, c);
                            bajar(fi, ci);
                          }
                        }}
                        inputMode="decimal"
                        aria-label={`${c.titulo}: ${f.nombre}${estado === "desaprobada" ? " (desaprobada)" : ""}`}
                        aria-invalid={Boolean(error)}
                        title={error ?? (estado === "desaprobada" ? "Desaprobada" : undefined)}
                        className={`min-h-10 w-20 rounded-[var(--doc-radio-campo)] border px-2 py-1 text-center font-semibold sm:min-h-0 ${error ? "border-[var(--doc-peligro)]" : est === "ok" ? "border-[var(--doc-primario-claro)]" : "border-[var(--doc-borde-campo)]"} ${claseDeNota(estado) || "bg-transparent text-[var(--doc-texto)]"}`}
                      />
                      {error ? (
                        <span className="block max-w-32 text-xs text-[var(--doc-peligro)]">
                          {error}
                        </span>
                      ) : null}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
