"use client";

import { useActionState, useId } from "react";
import { asignarCoordinadorAction, type CoordinadorState } from "./coordinador-actions";

const inicial: CoordinadorState = { error: null, ok: null };

export type CandidatoProps = { userId: number; nombre: string };

/**
 * Quién coordina esta cobertura.
 *
 * Es una **referencia**, no un permiso, y la pantalla lo dice con todas las letras: quien lo lee
 * tiene que entender que asignar a alguien no le saca nada al resto. Sin esa aclaración, la
 * primera lectura de «Quién coordina: Vane» es «entonces los demás ya no pueden».
 *
 * `puedeCoordinar` esconde el formulario para quien sólo revisa, igual que en `EquipoPanel`, y la
 * acción vuelve a pedir `requireCoveragesCoordinator()` en el servidor: esto es cortesía, no el
 * control.
 *
 * El desplegable incluye siempre la opción de dejarla sin coordinador: poner un nombre y no poder
 * sacarlo sería un callejón sin salida de los que este módulo ya tuvo (ver
 * `lib/coverages/criterios-callejones.test.ts`).
 *
 * **Y arranca en quien coordina hoy, no en blanco.** Arrancaba siempre en «Sin coordinador
 * asignado», aunque arriba dijera «Andrés Preumayr»: la misma pantalla afirmaba dos cosas
 * distintas. Peor que confuso, era destructivo — quien entraba a cambiar otra cosa y apretaba
 * «Guardar quién coordina» sin tocar el desplegable borraba la asignación sin haberla tocado, y
 * la organización se quedaba sin referencia. Ver `lib/coverages/coordinador-en-pantalla.test.ts`.
 */
export function CoordinadorPanel({
  coverageId,
  coordinadorActual,
  coordinadorActualId,
  candidatos,
  puedeCoordinar,
  puedeAsignar,
}: {
  coverageId: string;
  /** El nombre de quien coordina hoy, o `null` si todavía nadie. */
  coordinadorActual: string | null;
  /** Quién coordina hoy, para que el desplegable arranque en esa persona y no en blanco. */
  coordinadorActualId: number | null;
  candidatos: CandidatoProps[];
  puedeCoordinar: boolean;
  /** Si la cobertura todavía está viva. Una cerrada o cancelada no se coordina más. */
  puedeAsignar: boolean;
}) {
  const [state, asignar, guardando] = useActionState(asignarCoordinadorAction, inicial);
  const idBase = useId();

  // Con quién arranca el desplegable. Se exige que la persona esté entre los candidatos: si
  // quien coordina perdió el permiso, su id ya no es una opción de la lista y dejarlo como valor
  // inicial haría que el navegador cayera en la primera opción sin avisar.
  const seleccionado =
    coordinadorActualId !== null && candidatos.some((c) => c.userId === coordinadorActualId)
      ? String(coordinadorActualId)
      : "";

  return (
    <section className="fo-card space-y-4 p-5">
      <div className="space-y-1">
        <h2 className="text-base font-semibold">Quién gestiona el evento</h2>
        <p className="text-sm leading-relaxed text-[var(--fo-muted)]">
          Es quien recibe el pedido de la organización, lo autoriza y manda la convocatoria a
          los voluntarios: la organización sabe con quién hablar y el equipo sabe quién está al
          frente. No le quita nada a nadie — cualquiera del equipo con el permiso de gestionar
          eventos sigue pudiendo trabajar en esta.
        </p>
      </div>

      <p className="text-sm">
        {coordinadorActual ? (
          <span className="font-medium">{coordinadorActual}</span>
        ) : (
          <span className="text-[var(--fo-muted)]">Todavía no hay nadie asignado.</span>
        )}
      </p>

      <Aviso state={state} />

      {!puedeCoordinar ? null : !puedeAsignar ? (
        <p className="text-sm text-[var(--fo-muted)]">
          Esta cobertura ya está cerrada, así que no hay nada que gestionar.
        </p>
      ) : candidatos.length === 0 ? (
        <p className="text-sm text-[var(--fo-muted)]">
          Todavía nadie de la institución puede gestionar eventos de coberturas. El permiso se
          da en Comisión directiva, dentro del rol de cada persona.
        </p>
      ) : (
        <form action={asignar} className="space-y-3">
          <input type="hidden" name="coverageId" value={coverageId} />
          <div className="fo-field-stack">
            <label className="fo-label" htmlFor={`${idBase}-quien`}>
              Quién gestiona el evento
            </label>
            <p className="fo-helper">
              Le avisamos a la organización que esta persona es su referencia.
            </p>
            <select
              // `key` fuerza a rehacer el desplegable cuando cambia quién gestiona. Sin eso, al
              // guardar, React conserva el elemento que ya estaba —`defaultValue` sólo manda la
              // primera vez— y el desplegable seguiría mostrando el valor viejo.
              key={seleccionado}
              id={`${idBase}-quien`}
              name="coordinatorUserId"
              defaultValue={seleccionado}
              className="fo-input"
              disabled={guardando}
            >
              <option value="">Sin nadie asignado</option>
              {candidatos.map((c) => (
                <option key={c.userId} value={c.userId}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            className="fo-btn fo-btn-primary min-h-11 text-sm"
            disabled={guardando}
          >
            {guardando ? "Guardando…" : "Guardar quién gestiona el evento"}
          </button>
        </form>
      )}
    </section>
  );
}

/**
 * El aviso de la acción, en el mismo orden que el resto del módulo: el error primero, después lo
 * que salió a medias, y al final lo que salió bien.
 *
 * El del medio es real acá: la asignación quedó guardada pero el correo a la organización no
 * salió (o no tiene correo cargado). Pintarlo de verde haría pensar que la organización ya sabe a
 * quién llamar.
 */
function Aviso({ state }: { state: CoordinadorState }) {
  if (state.error) {
    return (
      <p
        role="alert"
        className="fo-alert-error rounded-[var(--fo-radius-sm)] p-3 text-sm leading-relaxed text-[var(--fo-danger)]"
      >
        {state.error}
      </p>
    );
  }
  return (
    <>
      {state.warn ? (
        <p
          role="alert"
          className="fo-alert-warning rounded-[var(--fo-radius-sm)] p-3 text-sm leading-relaxed"
        >
          {state.warn}
        </p>
      ) : null}
      {state.ok ? (
        <p
          role="status"
          className="fo-alert-success rounded-[var(--fo-radius-sm)] p-3 text-sm leading-relaxed"
        >
          {state.ok}
        </p>
      ) : null}
    </>
  );
}
