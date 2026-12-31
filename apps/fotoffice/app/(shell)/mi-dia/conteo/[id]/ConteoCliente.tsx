"use client";

import { useState, useTransition } from "react";
import {
  armarDatos,
  CAMPOS,
  etiquetaDeCampo,
  textoGuardado,
  textoPedido,
  type CampoConteo,
  type EstadoFormulario,
  type PendienteFormulario,
  type RenglonFormulario,
} from "@/lib/agentes/stock/conteo-formulario";
import { guardarConteoAccion } from "./acciones";

const CLASE_NUMERO =
  "w-full rounded-md border border-[var(--fo-border)] bg-[var(--fo-bg)] px-3 py-3 text-center text-2xl text-[var(--fo-text)]";
const CLASE_TARJETA = "space-y-3 rounded-lg border border-[var(--fo-border)] p-4";

export type Props = {
  conteoId: string;
  titulo: string;
  puedeCargar: boolean;
  renglones: RenglonFormulario[];
  pendientes: PendienteFormulario[];
  /** Con el conteo HECHO: lo que se contó, sólo para leer. */
  contado: { id: string; nombre: string; resumen: string }[] | null;
};

export function ConteoCliente({ conteoId, titulo, puedeCargar, renglones, pendientes, contado }: Props) {
  const [estado, setEstado] = useState<EstadoFormulario>({ renglones: {}, llegaron: {} });
  // Se conserva cuando la página se refresca ya con el conteo hecho.
  const [guardado, setGuardado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, iniciar] = useTransition();
  const { datos, faltan } = armarDatos(renglones, pendientes, estado);

  const escribir = (id: string, campo: CampoConteo, valor: string) =>
    setEstado((e) => ({ ...e, renglones: { ...e.renglones, [id]: { ...e.renglones[id], [campo]: valor.replace(/\D/g, "") } } }));
  const marcar = (id: string, cambio: { llego?: boolean; cantidad?: string }) =>
    setEstado((e) => ({ ...e, llegaron: { ...e.llegaron, [id]: { ...{ llego: false }, ...e.llegaron[id], ...cambio } } }));

  function guardar() {
    iniciar(async () => {
      setError(null);
      try {
        const r = await guardarConteoAccion(conteoId, datos);
        if (r.ok) setGuardado(textoGuardado(r.diferenciasGrandes));
        else setError(r.error);
      } catch {
        setError("No se pudo guardar el conteo. Probá de nuevo en un rato.");
      }
    });
  }

  return (
    <div className="mx-auto w-full max-w-xl space-y-4">
      <h1 className="text-xl font-semibold text-[var(--fo-text)]">{titulo}</h1>
      {guardado ? (
        <p role="status" className="rounded-md border border-[var(--fo-border)] p-3 text-sm font-medium text-[var(--fo-text)]">
          {guardado}
        </p>
      ) : null}

      {/* Fuera del formulario: sigue a la vista si la página se refresca ya sin él. */}
      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : null}

      {contado ? (
        <ul className="space-y-2">
          {contado.map((r) => (
            <li key={r.id} className="rounded-lg border border-[var(--fo-border)] p-4">
              <p className="break-words font-medium text-[var(--fo-text)]">{r.nombre}</p>
              <p className="text-sm text-[var(--fo-text)]">{r.resumen}</p>
            </li>
          ))}
        </ul>
      ) : guardado ? null : !puedeCargar ? (
        <>
          <p className="text-sm text-[var(--fo-text)]">Todavía no se contó. Lo carga la persona responsable de Stock.</p>
          <ul className="list-disc pl-5 text-sm text-[var(--fo-text)]">
            {renglones.map((r) => (
              <li key={r.id}>{r.nombre}</li>
            ))}
          </ul>
        </>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (faltan.length === 0 && !guardando) guardar();
          }}
        >
          {pendientes.length > 0 ? (
            <section className={CLASE_TARJETA}>
              <h2 className="font-semibold text-[var(--fo-text)]">¿Llegó algo de esto?</h2>
              {pendientes.map((p) => {
                const marca = estado.llegaron[p.id];
                return (
                  <div key={p.id} className="space-y-2">
                    <label className="flex items-center gap-3 text-sm text-[var(--fo-text)]">
                      <input type="checkbox" className="h-6 w-6" checked={marca?.llego ?? false} onChange={(e) => marcar(p.id, { llego: e.target.checked })} />
                      <span className="break-words">
                        {p.nombre}: {textoPedido(p.cantidad, p.unidad, p.porPaquete)}
                        {p.proveedorNombre ? ` · ${p.proveedorNombre}` : ""}
                      </span>
                    </label>
                    {marca?.llego ? (
                      <label className="block text-sm text-[var(--fo-text)]">
                        Cantidad que llegó (en {p.unidad})
                        <input
                          className={CLASE_NUMERO}
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={7}
                          value={marca.cantidad ?? String(p.cantidad)}
                          onChange={(e) => marcar(p.id, { cantidad: e.target.value.replace(/\D/g, "") })}
                        />
                      </label>
                    ) : null}
                  </div>
                );
              })}
            </section>
          ) : null}

          {renglones.map((r) => (
            <fieldset key={r.id} className={CLASE_TARJETA}>
              <legend className="break-words px-1 font-medium text-[var(--fo-text)]">{r.nombre}</legend>
              <div className={CAMPOS[r.tipo].length > 1 ? "grid grid-cols-2 items-end gap-3" : ""}>
                {CAMPOS[r.tipo].map((campo) => (
                  <label key={campo} className="block text-sm text-[var(--fo-text)]">
                    {etiquetaDeCampo(campo, r.porPaquete)}
                    <input
                      className={CLASE_NUMERO}
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={7}
                      value={estado.renglones[r.id]?.[campo] ?? ""}
                      onChange={(e) => escribir(r.id, campo, e.target.value)}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
          ))}

          {faltan.length > 0 ? <p className="text-sm text-[var(--fo-text)]">Falta completar: {faltan.join("; ")}.</p> : null}
          <button type="submit" className="fo-btn fo-btn-primary w-full py-3 text-base" disabled={faltan.length > 0 || guardando}>
            {guardando ? "Guardando…" : "Listo"}
          </button>
        </form>
      )}
    </div>
  );
}
