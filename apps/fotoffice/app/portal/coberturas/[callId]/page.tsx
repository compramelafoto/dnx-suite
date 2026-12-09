import Link from "next/link";
import { notFound } from "next/navigation";
import { LugarConfirmado } from "@/components/coberturas/lugar-confirmado";
import { SinAccesoAlEnlace } from "@/components/coberturas/sin-acceso-al-enlace";
import { requireAuth } from "@/lib/auth";
import { resolverEnlaceDeConvocatoria } from "@/lib/coverages/acceso-por-enlace-server";
import { leAlcanzaLaConvocatoria } from "@/lib/coverages/alcance";
import { horarioDelRol } from "@/lib/coverages/convocatoria-en-palabras";
import { loadCallForPortal } from "@/lib/coverages/repository";
import { lugaresLibres, type EstadoDeRol } from "@/lib/coverages/cupos";
import { puedePostularse, type CandidatoAConvocatoria } from "@/lib/coverages/elegibilidad";
import { ASSIGNMENT_LIVE_STATUSES } from "@/lib/coverages/states";
import { fechaHoraArgentina, horaArgentina } from "@/lib/coverages/format";
import { PostularseForm } from "./postularse-form";

export const dynamic = "force-dynamic";

/**
 * El detalle de una convocatoria: qué actividad es, cuándo, dónde y qué roles hacen falta.
 *
 * **Es el enlace que viaja por correo**, así que lo primero que pasa acá es resolver de qué
 * institución es la convocatoria —desde el `callId`, no desde la persona— y recién después
 * verificar si quien la abre puede verla (ver `lib/coverages/acceso-por-enlace-server.ts`).
 * Antes era al revés: se resolvía la institución desde la persona (la cookie del último perfil;
 * si no, su ficha ACTIVE más antigua) y se buscaba la convocatoria ahí adentro, con lo cual el
 * `callId` del enlace no decidía nada. El coordinador sin ficha de socio terminaba en `/portal`
 * y quien era socio de otra institución terminaba en el portal de esa otra, los dos sin una
 * palabra de explicación.
 *
 * Cuando no puede verla, la pantalla se lo dice con el nombre de la institución y el motivo, y no
 * muestra ni un dato de la cobertura (ver `SinAccesoAlEnlace`).
 *
 * La dirección se muestra completa (§3.4 del diseño): quien la ve es un colaborador con sesión
 * iniciada, y sin la dirección no puede decidir si le queda cerca. Lo único que NO se muestra
 * es `privateBriefing` — eso es solo para quien ya está asignado, y `loadCallForPortal` ni
 * siquiera lo trae.
 *
 * Por rol se calcula `puedePostularse` con los datos de este instante: si no puede, se muestra
 * el motivo (uno de los mensajes amables de `elegibilidad.ts`) en vez del botón. Un rol
 * completo no bloquea — se ofrece anotarse como suplente — es la misma función la que ya
 * decide eso.
 */
export default async function PortalCoberturaDetallePage({
  params,
}: {
  params: Promise<{ callId: string }>;
}) {
  const user = await requireAuth();
  const { callId } = await params;

  const enlace = await resolverEnlaceDeConvocatoria({ userId: user.id, callId });
  if (enlace.estado === "NO_EXISTE") notFound();
  if (enlace.estado === "SIN_ACCESO") return <SinAccesoAlEnlace motivo={enlace.motivo} />;

  const call = await loadCallForPortal({ workspaceId: enlace.workspaceId, callId });
  // La convocatoria existía un momento antes (`resolverEnlaceDeConvocatoria` la encontró): si
  // ahora no está, la borraron entre las dos consultas.
  if (!call) notFound();

  const ahora = new Date();
  // La misma regla que decide el listado del portal y el aviso por correo (ver `alcance.ts`).
  // Se resuelve una vez, fuera del mapa de roles: la visibilidad es de la convocatoria, no de
  // cada rol, y calcularla adentro sugeriría que un rol puede corresponderte y otro no.
  const leCorresponde = leAlcanzaLaConvocatoria(call, enlace.perfil);
  const roles = call.coverage.roles.map((r) => {
    const estado: EstadoDeRol = {
      vacancies: r.vacancies,
      asignadasVivas: r.assignments.filter((a) =>
        (ASSIGNMENT_LIVE_STATUSES as readonly string[]).includes(a.status),
      ).length,
      asignadasAceptadas: 0, // esta pantalla no lo necesita: no distingue invitado de confirmado
    };
    // Este rol es de una sola cobertura, pero "ya está asignado" es una regla de la COBERTURA
    // entera (ver `CoverageAssignment.@@unique([coverageId, memberId])`): si esta persona quedó
    // en otro rol de la misma cobertura, tampoco puede postularse a este.
    const yaEstaAsignado = call.coverage.roles.some((otro) =>
      otro.assignments.some(
        (a) =>
          a.memberId === enlace.member.id &&
          (ASSIGNMENT_LIVE_STATUSES as readonly string[]).includes(a.status),
      ),
    );
    const yaSePostulo = r.applications.some((a) => a.memberId === enlace.member.id);

    const candidato: CandidatoAConvocatoria = {
      tienePerfilActivo: true, // ya se verificó arriba: sin esto, la pantalla ni siquiera llega acá
      yaSePostulo,
      yaEstaAsignado,
      convocatoriaStatus: call.status,
      cierreDePostulaciones: call.applicationsCloseAt,
      leCorresponde,
    };

    return {
      ...r,
      estado,
      elegibilidad: puedePostularse(candidato, ahora),
      // El horario propio del rol, sólo si no es el del evento entero: si coincide, ya se leyó
      // arriba en «Cuándo» y repetirlo haría dudar de si son dos horarios distintos.
      horarioPropio: horarioDelRol({
        roleStartsAt: r.startsAt,
        roleEndsAt: r.endsAt,
        coverageStartsAt: call.coverage.startsAt,
        coverageEndsAt: call.coverage.endsAt,
      }),
    };
  });

  return (
    <div className="space-y-6">
      <Volver />

      <header className="space-y-2">
        {/*
          De qué institución es, dicho acá y siempre.

          Quien llega por el enlace del correo puede ser socio de dos instituciones, y el
          encabezado del portal muestra la que trae "recordada" en la cookie — que no tiene por
          qué ser esta. Resolver la convocatoria desde el `callId` arregla a dónde lleva el
          enlace; esta línea arregla lo otro que quedaba: que se entienda de quién es lo que
          está mirando, sin depender de lo que diga el marco de alrededor.
        */}
        <p className="text-xs uppercase tracking-wide text-[var(--fo-muted-soft)]">
          Convocatoria de {enlace.institucion}
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">{call.title}</h1>
        {call.publicSummary ? (
          <p className="text-sm leading-relaxed text-[var(--fo-muted)]">{call.publicSummary}</p>
        ) : null}
      </header>

      <section className="fo-card space-y-3 p-5">
        <Dato
          label="Cuándo"
          valor={`${fechaHoraArgentina(call.coverage.startsAt)} a ${horaArgentina(call.coverage.endsAt)}`}
        />
        {/*
          Acá el punto no es un adorno: quien lee esta pantalla está decidiendo si se anota, y
          "Ricchieri 426" no dice lo mismo que abrir el mapa y ver que le queda a diez cuadras.
        */}
        <div className="text-sm">
          <span className="text-[var(--fo-muted)]">Dónde: </span>
          <LugarConfirmado
            direccion={
              [call.coverage.addressLine, call.coverage.city].filter(Boolean).join(", ") || "—"
            }
            latitude={call.coverage.latitude}
            longitude={call.coverage.longitude}
          />
        </div>
        {call.coverage.instructions ? (
          <Dato label="Instrucciones" valor={call.coverage.instructions} />
        ) : null}
        {call.applicationsCloseAt ? (
          <Dato label="Cierre de postulaciones" valor={fechaHoraArgentina(call.applicationsCloseAt)} />
        ) : null}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Roles</h2>
        {roles.length === 0 ? (
          <p className="fo-card p-6 text-sm text-[var(--fo-muted)]">
            Esta convocatoria todavía no tiene roles cargados.
          </p>
        ) : (
          <ul className="space-y-3">
            {roles.map((r) => (
              <li key={r.id} className="fo-card space-y-3 p-5">
                <div className="space-y-1">
                  <p className="font-medium">{r.name}</p>
                  {/*
                   * Los tres, no uno.
                   *
                   * El correo decía «Hace falta llevar: flash» y esta pantalla —a la que se
                   * llega desde ese mismo correo— mostraba sólo `requirements`: quien venía a
                   * anotarse veía MENOS de lo que le habían prometido, justo el dato con el que
                   * decide si puede. Los títulos son los del correo, a propósito: es el mismo
                   * dato y tiene que leerse igual en los dos lados.
                   */}
                  <QueHaceFalta rol={r} />
                  <p className="text-sm">
                    {lugaresLibres(r.estado) > 0
                      ? `${lugaresLibres(r.estado)} ${
                          lugaresLibres(r.estado) === 1 ? "lugar libre" : "lugares libres"
                        }`
                      : "El equipo ya está completo. Podés anotarte igual, como suplente."}
                  </p>
                </div>

                {r.elegibilidad.puede ? (
                  <PostularseForm callId={call.id} roleId={r.id} />
                ) : (
                  <p className="text-sm text-[var(--fo-muted)]">{r.elegibilidad.motivo}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Volver() {
  return (
    <Link
      href="/portal/coberturas"
      className="text-sm text-[var(--fo-muted)] underline underline-offset-4"
    >
      Volver a coberturas
    </Link>
  );
}

function Dato({ label, valor }: { label: string; valor: string }) {
  return (
    <p className="text-sm">
      <span className="text-[var(--fo-muted)]">{label}: </span>
      {valor}
    </p>
  );
}

/**
 * Qué hace falta para un rol, los tres renglones.
 *
 * **Los títulos son los mismos que usa el correo** («Hace falta llevar», «Experiencia»,
 * «Además»), y no es cosmética: a esta pantalla se llega desde ese correo, y leer el mismo dato
 * con dos nombres distintos hace dudar de si es el mismo dato.
 *
 * Lo que no está no deja renglón, igual que en el correo: un rol sin requisitos no muestra
 * «Hace falta llevar: —».
 */
function QueHaceFalta({
  rol,
}: {
  rol: {
    horarioPropio: string | null;
    equipmentRequired: string | null;
    minExperience: string | null;
    requirements: string | null;
  };
}) {
  const renglones: [string, string | null][] = [
    ["Horario", rol.horarioPropio],
    ["Hace falta llevar", rol.equipmentRequired],
    ["Experiencia", rol.minExperience],
    ["Además", rol.requirements],
  ];
  const cargados = renglones.filter(([, valor]) => valor);
  if (cargados.length === 0) return null;

  return (
    <ul className="space-y-1">
      {cargados.map(([titulo, valor]) => (
        <li key={titulo} className="text-sm leading-relaxed text-[var(--fo-muted)]">
          <span className="font-medium text-[var(--fo-text)]">{titulo}:</span> {valor}
        </li>
      ))}
    </ul>
  );
}
