"use client";

import { useActionState, useId } from "react";
import { elegirTamanoDeDescargaAction, type GaleriaState } from "./galeria-actions";

const inicial: GaleriaState = { error: null, ok: null };

/**
 * Qué tamaño se le ofrece a la organización en esta entrega.
 *
 * Arranca en el tamaño que está guardado, no en blanco: un desplegable que dice «liviana» cuando
 * arriba figura «original» hace que la pantalla se contradiga, y guardar sin tocarlo cambiaría la
 * entrega sin que nadie lo haya pedido. Es el mismo cuidado que `CoordinadorPanel`.
 *
 * El permiso se vuelve a mirar en el servidor: esconder el formulario es cortesía, no el control.
 */
export function SelectorDeTamano({
  deliverableId,
  coverageId,
  tamanoActual,
}: {
  deliverableId: string;
  /** Para refrescar la ficha después de guardar. */
  coverageId: string;
  tamanoActual: "ORIGINAL" | "LIVIANA";
}) {
  const [state, guardar, guardando] = useActionState(elegirTamanoDeDescargaAction, inicial);
  const id = useId();

  return (
    <form action={guardar} className="space-y-2">
      <input type="hidden" name="deliverableId" value={deliverableId} />
      <input type="hidden" name="coverageId" value={coverageId} />
      <div className="flex flex-wrap items-end gap-2">
        <div className="fo-field-stack">
          <label className="fo-label" htmlFor={id}>
            Qué tamaño se le ofrece a la organización
          </label>
          <select id={id} name="tamano" defaultValue={tamanoActual} className="fo-input">
            <option value="LIVIANA">Liviana (1.600 px) — sirve para redes y para imprimir chico</option>
            <option value="ORIGINAL">Original — el archivo tal cual se subió</option>
          </select>
        </div>
        <button
          type="submit"
          disabled={guardando}
          className="fo-btn fo-btn-primary min-h-11 text-sm"
        >
          {guardando ? "Guardando…" : "Guardar el tamaño"}
        </button>
      </div>

      {state.error ? (
        <p
          className="fo-alert-error rounded-[var(--fo-radius-sm)] p-3 text-sm leading-relaxed text-[var(--fo-danger)]"
          role="alert"
        >
          {state.error}
        </p>
      ) : null}
      {state.ok ? (
        <p className="fo-alert-success rounded-[var(--fo-radius-sm)] p-3 text-sm leading-relaxed">
          {state.ok}
        </p>
      ) : null}
    </form>
  );
}
