"use client";

import { useActionState, useState } from "react";
import { bajarmeDeLaActividadAction, type BajarmeState } from "@/app/actions/coverage-portal";
import type { TextosDeLaBaja } from "@/lib/coverages/baja-voluntario";

const inicial: BajarmeState = { error: null, ok: null };

/**
 * «Esta vez no voy a poder»: la salida que el portal no tenía.
 *
 * **Dos pasos y no uno.** El botón abre un panel y recién ahí se avisa de verdad. Esta pantalla
 * se abre desde el teléfono y el botón queda debajo de los datos del evento, al alcance del
 * pulgar: un solo toque que diera de baja sin preguntar daría de baja a quien sólo quería leer
 * la dirección. El segundo paso no es una advertencia, es una confirmación con el campo
 * opcional adentro.
 *
 * **Los textos vienen de `baja-voluntario.ts` y no están escritos acá.** Cambian según falten
 * más o menos de 72 horas, y son los mismos que el servidor devuelve al terminar: si viviera
 * una copia en este archivo, la pantalla y la confirmación se irían separando con el tiempo.
 * Además, esos textos tienen una prueba de tono que no alcanzaría a un literal escrito acá.
 *
 * **El botón de volver no está deshabilitado mientras se envía.** Quien se arrepintió a mitad
 * de camino tiene que poder cerrar el panel; lo que no puede es avisar dos veces, y para eso
 * alcanza con deshabilitar el que envía (el servidor lo frena igual, con el estado en el
 * `where` de la escritura).
 */
export function BajarmeForm({
  assignmentId,
  textos,
}: {
  assignmentId: string;
  textos: TextosDeLaBaja;
}) {
  const [abierto, setAbierto] = useState(false);
  const [state, avisar, enviando] = useActionState(bajarmeDeLaActividadAction, inicial);

  if (state.ok) {
    return <p className="text-sm font-medium text-[var(--fo-success)]">{state.ok}</p>;
  }

  if (!abierto) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-[var(--fo-muted)]">{textos.invitacion}</p>
        <button
          type="button"
          onClick={() => setAbierto(true)}
          className="fo-btn fo-btn-secondary min-h-11 w-full sm:w-auto"
        >
          {textos.etiquetaBoton}
        </button>
      </div>
    );
  }

  return (
    <form action={avisar} className="space-y-3">
      <input type="hidden" name="assignmentId" value={assignmentId} />
      <h3 className="text-base font-semibold">{textos.titulo}</h3>
      <p className="text-sm text-[var(--fo-muted)]">{textos.explicacion}</p>
      <label className="fo-field-stack">
        <span className="fo-label">{textos.ayudaDelCampo}</span>
        <textarea name="motivo" rows={2} className="fo-input" disabled={enviando} />
      </label>
      {state.error ? (
        <p role="alert" className="text-sm text-[var(--fo-danger)]">
          {state.error}
        </p>
      ) : null}
      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          type="submit"
          className="fo-btn fo-btn-primary min-h-11 w-full sm:w-auto"
          disabled={enviando}
        >
          {enviando ? "Avisando…" : "Avisar que no voy"}
        </button>
        <button
          type="button"
          onClick={() => setAbierto(false)}
          className="fo-btn fo-btn-secondary min-h-11 w-full sm:w-auto"
        >
          Volver
        </button>
      </div>
    </form>
  );
}
