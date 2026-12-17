"use client";

import { useState } from "react";
import { NOMBRE_TIPO_CONSIGNA, TIPOS_CONSIGNA, type TipoConsigna } from "@/lib/registro-docente/banco";
import { resumenEnunciado, textoPuntos } from "@/lib/registro-docente/banco-pantalla";
import { consignasDeOtraPlanificacionAction, traerConsignasAction, type ConsignaDeOtraPlan } from "../banco-actions";
import { MensajeError, useAccion } from "./usar-accion";

const nombreTipo = (t: string) => ((TIPOS_CONSIGNA as readonly string[]).includes(t) ? NOMBRE_TIPO_CONSIGNA[t as TipoConsigna] : "Consigna");

/**
 * «Traer de otra planificación»: elige otra planificación del espacio, marca sus consignas y las
 * copia al final de la unidad elegida (sin clase ni material: eso queda en la planificación de origen).
 */
export function TraerConsignas({
  pid,
  planificaciones,
  unidades,
}: {
  pid: string;
  planificaciones: { id: string; titulo: string }[];
  unidades: { id: string; numero: number; titulo: string }[];
}) {
  const carga = useAccion();
  const traer = useAccion();
  const [origen, setOrigen] = useState("");
  const [consignas, setConsignas] = useState<ConsignaDeOtraPlan[] | null>(null);
  const [elegidas, setElegidas] = useState<string[]>([]);
  const [destino, setDestino] = useState(unidades[0]?.id ?? "");
  const [aviso, setAviso] = useState<string | null>(null);

  if (planificaciones.length === 0) {
    return <p className="text-sm text-[var(--fo-muted)]">No hay otras planificaciones en este espacio.</p>;
  }

  function elegirOrigen(id: string) {
    setOrigen(id);
    setConsignas(null);
    setElegidas([]);
    setAviso(null);
    if (!id) return;
    carga.correr(
      () => consignasDeOtraPlanificacionAction(pid, id),
      (r) => setConsignas(r.consignas),
    );
  }

  return (
    <div className="space-y-3">
      <label className="block max-w-[24rem]">
        <span className="fo-label">Planificación</span>
        <select className="fo-input w-full" value={origen} onChange={(e) => elegirOrigen(e.target.value)} disabled={carga.pendiente}>
          <option value="">Elegí una planificación…</option>
          {planificaciones.map((p) => (
            <option key={p.id} value={p.id}>
              {p.titulo}
            </option>
          ))}
        </select>
      </label>
      <MensajeError error={carga.error} />
      {carga.pendiente ? <p className="text-sm text-[var(--fo-muted)]">Buscando consignas…</p> : null}

      {consignas ? (
        consignas.length === 0 ? (
          <p className="text-sm text-[var(--fo-muted)]">Esa planificación no tiene consignas en su banco.</p>
        ) : (
          <>
            <ul className="max-h-80 space-y-1 overflow-y-auto rounded border border-[var(--fo-border)] p-3">
              {consignas.map((c) => (
                <li key={c.id}>
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={elegidas.includes(c.id)}
                      onChange={(e) => setElegidas((xs) => (e.target.checked ? [...xs, c.id] : xs.filter((x) => x !== c.id)))}
                    />
                    <span>
                      <span className="text-xs text-[var(--fo-muted)]">
                        {[c.unidad, nombreTipo(c.tipo), textoPuntos(c.puntaje)].filter(Boolean).join(" · ")}
                      </span>
                      <span className="block">{resumenEnunciado(c.enunciado)}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-end gap-2">
              <label>
                <span className="fo-label">Copiarlas a</span>
                <select className="fo-input" value={destino} onChange={(e) => setDestino(e.target.value)}>
                  {unidades.map((u) => (
                    <option key={u.id} value={u.id}>
                      Unidad {u.numero}: {u.titulo}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="fo-btn fo-btn-primary text-sm"
                disabled={traer.pendiente || elegidas.length === 0 || !destino}
                onClick={() =>
                  traer.correr(
                    () => traerConsignasAction(pid, destino, elegidas),
                    (r) => {
                      setElegidas([]);
                      setAviso(r.cantidad === 1 ? "Se copió 1 consigna al banco." : `Se copiaron ${r.cantidad} consignas al banco.`);
                    },
                  )
                }
              >
                {traer.pendiente ? "Copiando…" : elegidas.length ? `Traer ${elegidas.length === 1 ? "la elegida" : `las ${elegidas.length} elegidas`}` : "Elegí consignas"}
              </button>
            </div>
            <MensajeError error={traer.error} />
            {aviso ? <p role="status" className="fo-alert-success text-sm">{aviso}</p> : null}
          </>
        )
      ) : null}
    </div>
  );
}
