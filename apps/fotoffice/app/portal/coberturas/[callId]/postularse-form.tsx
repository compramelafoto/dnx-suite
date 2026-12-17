"use client";

import { useActionState } from "react";
import { postularseAction, type PostularseState } from "@/app/actions/coverage-portal";

const inicial: PostularseState = { error: null, ok: null };

/**
 * El botón de anotarse a un rol, con su mensaje opcional.
 *
 * Un formulario por rol: cada instancia de este componente lleva su propio estado de
 * `useActionState`, así que anotarse a un rol no deshabilita el botón de otro en la misma
 * pantalla.
 *
 * **El campo no pregunta una sola cosa.** Decía "contanos por qué querés participar", y eso
 * dejaba afuera lo que más le sirve a quien coordina: una duda sobre el evento, un horario que
 * complica, que se llega más tarde, con qué equipo se viene. Quien tenía algo de eso para decir
 * no encontraba dónde, porque el campo preguntaba otra cosa — y en el otro extremo está el
 * voluntario que no tiene ningún motivo que contar y deja el campo vacío por no saber qué poner.
 * Ahora la pregunta es abierta y los ejemplos van debajo: el motivo sigue siendo una respuesta
 * válida, pero no la única.
 *
 * El botón queda deshabilitado mientras se envía — no solo por prolijidad: en el teléfono, con
 * la conexión de un evento cualquiera, un segundo toque antes de que vuelva la respuesta es un
 * caso real, y generaría una segunda postulación si el botón siguiera activo (el servidor la
 * frena igual, ver `coverage-portal.ts`, pero evitarla acá evita el mensaje de error de más).
 */
export function PostularseForm({ callId, roleId }: { callId: string; roleId: string }) {
  const [state, action, enviando] = useActionState(postularseAction, inicial);

  if (state.ok) {
    return <p className="text-sm font-medium text-[var(--fo-success)]">{state.ok}</p>;
  }

  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="callId" value={callId} />
      <input type="hidden" name="roleId" value={roleId} />
      <label className="fo-field-stack">
        <span className="fo-label">¿Querés contarnos algo? (opcional)</span>
        <textarea name="message" rows={2} className="fo-input" disabled={enviando} />
      </label>
      <p className="fo-helper">
        Por qué te interesa, una duda sobre el evento, o algo que convenga avisar: un horario que
        te complica, que llegás más tarde, con qué equipo venís.
      </p>
      {/*
        Qué pasa si después no puede, dicho acá y no cuando ya es tarde.
        Es trabajo voluntario: esto no pide un compromiso ni advierte nada, avisa que la salida
        existe y que usarla no es ningún problema. Que alguien sepa de antemano que puede avisar
        es lo que hace que avise.
      */}
      <p className="fo-helper">
        Gracias por ofrecerte. Si quedás en el equipo te llegan todos los detalles por correo. Y
        si llegado el momento no podés ir, avisanos nomás desde acá: cuanto antes lo sepamos,
        más tiempo tenemos para acomodarnos. No hace falta que des explicaciones.
      </p>
      {state.error ? (
        <p role="alert" className="text-sm text-[var(--fo-danger)]">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        className="fo-btn fo-btn-primary min-h-11 w-full sm:w-auto"
        disabled={enviando}
      >
        {enviando ? "Enviando…" : "Quiero participar"}
      </button>
    </form>
  );
}
