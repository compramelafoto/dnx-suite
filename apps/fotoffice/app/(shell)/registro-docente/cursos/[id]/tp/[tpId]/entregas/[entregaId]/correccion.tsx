"use client";

import { useActionState, useState } from "react";
import { formatearNota, presentarNota } from "@/lib/registro-docente/notas";
import type { Redondeo } from "@/lib/registro-docente/reglas";
import { leerPuntaje, notaPonderada, type EstadoEntrega } from "@/lib/registro-docente/tp";
import type { PuntajeGuardado } from "@/lib/registro-docente/tp-servidor";
import { corregirAction, type EstadoFormulario } from "../../../actions";

const inicial: EstadoFormulario = { error: null };
const coma = (n: number) => String(n).replace(".", ",");

/**
 * Corrección de una entrega: puntaje (0 a 10) y comentario por consigna, la nota sugerida con su
 * cuenta y la nota final. Una corrección aprobada sólo se cambia volviendo a aprobar, así la
 * bandeja y la planilla nunca muestran notas distintas: por eso ahí no se ofrece «Guardar».
 */
export function Correccion({
  cursoId,
  tpId,
  entregaId,
  version,
  siguienteId,
  estado,
  puedeEditar,
  consignas,
  correccion,
  reglas,
}: {
  cursoId: string;
  tpId: string;
  entregaId: string;
  /** Marca de la entrega que se está viendo: si el estudiante la cambia, el servidor no guarda. */
  version: string;
  siguienteId: string | null;
  estado: EstadoEntrega;
  puedeEditar: boolean;
  consignas: { id: string; orden: number; texto: string; peso: number }[];
  correccion: { puntajes: Record<string, PuntajeGuardado>; notaFinal: number | null; devolucion: string | null; aprobadaAt: string | null } | null;
  reglas: { notaMinima: number; notaMaxima: number; decimales: boolean; redondeo: Redondeo };
}) {
  const [resultado, accion, enviando] = useActionState(corregirAction, inicial);
  // Controlados: React limpia los campos sin estado después de cada envío.
  const [puntajes, setPuntajes] = useState<Record<string, string>>(() =>
    Object.fromEntries(consignas.map((c) => {
      const p = correccion?.puntajes[c.id]?.puntaje;
      return [c.id, p === null || p === undefined ? "" : coma(p)];
    })),
  );
  const [comentarios, setComentarios] = useState<Record<string, string>>(() =>
    Object.fromEntries(consignas.map((c) => [c.id, correccion?.puntajes[c.id]?.comentario ?? ""])),
  );
  const [notaFinal, setNotaFinal] = useState(correccion?.notaFinal === null || correccion?.notaFinal === undefined ? "" : coma(correccion.notaFinal));
  const [devolucion, setDevolucion] = useState(correccion?.devolucion ?? "");

  const leidos = consignas.map((c) => ({ c, leido: leerPuntaje(puntajes[c.id] ?? "") }));
  const items = leidos.map(({ c, leido }) => ({ peso: c.peso, puntaje: leido.ok ? leido.valor : null }));
  const cruda = notaPonderada(items);
  const sugerida = cruda === null ? null : presentarNota(cruda, reglas);
  const cuenta =
    cruda === null
      ? null
      : `${items.map((it) => `${coma(it.puntaje!)} × ${it.peso} %`).join(" + ")} = ${sugerida !== cruda ? `${formatearNota(cruda)} →` : ""}`;
  const aprobada = estado === "APROBADA";
  // También después de una reentrega: mientras no se vuelva a aprobar, la planilla tiene la nota vieja
  // y el servidor no deja «Guardar» sin aprobar.
  const yaAprobadaAntes = Boolean(correccion?.aprobadaAt);

  return (
    <form action={accion} className="space-y-4">
      <input type="hidden" name="cursoId" value={cursoId} />
      <input type="hidden" name="tpId" value={tpId} />
      <input type="hidden" name="entregaId" value={entregaId} />
      <input type="hidden" name="version" value={version} />
      {siguienteId ? <input type="hidden" name="siguienteId" value={siguienteId} /> : null}

      {aprobada ? (
        <p className="fo-alert-success">
          Aprobada. Si cambiás algo, tocá «Aprobar» de nuevo para que la planilla tenga la nota nueva.
        </p>
      ) : null}

      <ol className="space-y-3">
        {leidos.map(({ c, leido }) => (
          <li key={c.id} className="fo-card space-y-2 p-4">
            <div className="flex items-start justify-between gap-3">
              <p className="whitespace-pre-line text-sm">
                <strong>{c.orden}.</strong> {c.texto}
              </p>
              <span className="shrink-0 rounded bg-[var(--fo-surface-muted)] px-2 py-0.5 text-xs">{c.peso} %</span>
            </div>
            <div className="flex flex-wrap items-start gap-3">
              <label className="w-24">
                <span className="fo-label">Puntaje</span>
                <input
                  name={`puntaje:${c.id}`}
                  inputMode="decimal"
                  placeholder="0 a 10"
                  value={puntajes[c.id] ?? ""}
                  onChange={(e) => setPuntajes((p) => ({ ...p, [c.id]: e.target.value }))}
                  disabled={!puedeEditar}
                  aria-invalid={!leido.ok}
                  className="fo-input w-full text-right"
                />
              </label>
              <label className="min-w-48 flex-1">
                <span className="fo-label">Comentario (opcional)</span>
                <input
                  name={`comentario:${c.id}`}
                  maxLength={4000}
                  value={comentarios[c.id] ?? ""}
                  onChange={(e) => setComentarios((p) => ({ ...p, [c.id]: e.target.value }))}
                  disabled={!puedeEditar}
                  className="fo-input w-full"
                />
              </label>
            </div>
            {!leido.ok ? <p className="text-sm text-[var(--fo-danger)]">{leido.error}</p> : null}
          </li>
        ))}
      </ol>

      <div className="fo-card space-y-3 p-4">
        <div>
          <p className="fo-helper">Nota sugerida</p>
          {cuenta ? (
            <p className="text-sm">
              {cuenta} <strong className="text-lg">{formatearNota(sugerida!)}</strong>
            </p>
          ) : (
            <p className="text-sm text-[var(--fo-muted)]">Completá el puntaje de todas las consignas para ver la cuenta.</p>
          )}
        </div>
        <label className="block w-40">
          <span className="fo-label">Nota final</span>
          <input
            name="notaFinal"
            inputMode="decimal"
            placeholder={sugerida === null ? "" : formatearNota(sugerida)}
            value={notaFinal}
            onChange={(e) => setNotaFinal(e.target.value)}
            disabled={!puedeEditar}
            className="fo-input w-full text-right"
          />
          <span className="fo-helper">
            De {reglas.notaMinima} a {reglas.notaMaxima}. Si la dejás vacía, queda la sugerida.
          </span>
        </label>
        <label className="block">
          <span className="fo-label">Devolución para el estudiante (opcional)</span>
          <textarea
            name="devolucion"
            rows={3}
            maxLength={4000}
            value={devolucion}
            onChange={(e) => setDevolucion(e.target.value)}
            disabled={!puedeEditar}
            className="fo-input w-full"
          />
        </label>
      </div>

      {resultado.error ? <p className="fo-alert-error">{resultado.error}</p> : null}

      {puedeEditar ? (
        <div className="flex flex-wrap gap-2">
          {!yaAprobadaAntes ? (
            <button name="accion" value="guardar" disabled={enviando} className="fo-btn fo-btn-secondary">
              Guardar
            </button>
          ) : null}
          <button name="accion" value="aprobar" disabled={enviando} className="fo-btn fo-btn-primary">
            Aprobar
          </button>
          {siguienteId ? (
            <button name="accion" value="siguiente" disabled={enviando} className="fo-btn fo-btn-primary">
              Aprobar y siguiente
            </button>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
