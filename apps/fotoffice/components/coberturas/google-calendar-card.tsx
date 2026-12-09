import Link from "next/link";
import { toggleGoogleCalendarAction } from "@/app/(shell)/coberturas/configuracion/calendario-actions";
import { COVERAGES_TIME_ZONE } from "@/lib/coverages/constants";

/** Igual criterio que `IntegrationStatusValue` de `@/lib/integrations/store`. */
export type CuentaDeGoogle = {
  email: string;
  status: "ACTIVE" | "NEEDS_RECONSENT" | "REVOKED";
};

/**
 * El interruptor de publicar las coberturas en el calendario de Google, dentro de la
 * configuración del módulo.
 *
 * La CUENTA no se conecta acá: eso vive en Integraciones, porque la misma cuenta sirve a
 * Reservas, a la Agenda y a esto. Esta tarjeta informa y enlaza.
 *
 * `cuenta` distingue «nunca se conectó nada» de «se conectó y el permiso se revocó desde
 * Google»: son dos situaciones distintas, y confundirlas le hace decir «falta conectar» a quien
 * en realidad tiene que retomar una cuenta que ya estaba.
 */
export function GoogleCalendarCard({
  enabled,
  cuenta,
  ultimaPasada,
  aviso,
}: {
  enabled: boolean;
  /** `null` = la institución no conectó ninguna cuenta de Google todavía. */
  cuenta: CuentaDeGoogle | null;
  ultimaPasada: Date | null;
  /** El aviso de la última pasada que falló, o null. */
  aviso: string | null;
}) {
  const activa = cuenta?.status === "ACTIVE";
  // Con el permiso revocado, «encendido» no es mentira (lo publicado queda como quedó), pero la
  // publicación está de hecho pausada hasta que alguien reconecte.
  const pausadaPorCuenta = enabled && !activa;

  return (
    <section className="fo-card space-y-4 p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h2 className="text-base font-semibold">Publicar las coberturas en Google Calendar</h2>
          <p className="max-w-2xl text-sm leading-relaxed text-[var(--fo-muted)]">
            Cada cobertura se anota en un calendario de la institución, con el horario, la
            dirección, los roles y quiénes van. Se actualiza solo: cuando alguien acepta o
            confirma, el evento lo dice.
          </p>
          {activa && cuenta ? (
            <p className="text-xs leading-relaxed text-[var(--fo-muted-soft)]">
              Van a la cuenta <span className="font-medium">{cuenta.email}</span>, a un calendario
              aparte que se llama &ldquo;FOTOFFICE · Coberturas&rdquo;. Los otros calendarios de esa
              cuenta no se tocan.
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
          {activa && cuenta ? (
            <form action={toggleGoogleCalendarAction}>
              <input type="hidden" name="enabled" value={enabled ? "false" : "true"} />
              <button
                type="submit"
                className={`fo-btn inline-flex text-sm ${enabled ? "fo-btn-secondary" : "fo-btn-primary"}`}
              >
                {enabled ? "Dejar de publicar" : "Empezar a publicar"}
              </button>
            </form>
          ) : cuenta ? (
            <>
              <span className="text-xs font-medium text-[var(--fo-danger)]">
                Necesita reconectarse
              </span>
              <span className="text-sm font-medium">{cuenta.email}</span>
              <p className="max-w-xs text-xs leading-relaxed text-[var(--fo-muted)] sm:text-right">
                El permiso se revocó desde la cuenta de Google.
              </p>
              <Link
                href="/workspace/configuracion/integraciones"
                className="fo-btn fo-btn-primary inline-flex text-sm"
              >
                Reconectar en Integraciones
              </Link>
            </>
          ) : (
            <>
              <span className="text-xs text-[var(--fo-muted)]">Falta conectar la cuenta</span>
              <Link
                href="/workspace/configuracion/integraciones"
                className="fo-btn fo-btn-primary inline-flex text-sm"
              >
                Ir a Integraciones
              </Link>
            </>
          )}
        </div>
      </div>

      {enabled ? (
        <p className="text-xs leading-relaxed text-[var(--fo-muted-soft)]">
          Lo que manda es el sistema: si alguien mueve o edita un evento en Google, la próxima
          pasada lo devuelve a lo que dice la cobertura. El briefing privado no viaja al
          calendario. Apagar esto no borra lo ya publicado.
        </p>
      ) : null}

      {pausadaPorCuenta ? (
        <p className="text-xs text-[var(--fo-danger)]" role="alert">
          La publicación está pausada hasta que se reconecte la cuenta de Google. Lo ya publicado
          no se pierde.
        </p>
      ) : enabled ? (
        <p className="text-xs text-[var(--fo-muted-soft)]">
          {ultimaPasada
            ? `Última vez: ${ultimaPasada.toLocaleString("es-AR", { timeZone: COVERAGES_TIME_ZONE })}.`
            : "La primera publicación está en curso: en unos minutos aparecen los eventos. Después se revisa cada diez minutos."}
        </p>
      ) : null}

      {activa && enabled && aviso ? (
        <p className="text-xs text-[var(--fo-danger)]" role="alert">
          {aviso}
        </p>
      ) : null}
    </section>
  );
}
