import Link from "next/link";
import { redirect } from "next/navigation";
import { BotonesDeCalendario } from "@/components/coberturas/botones-de-calendario";
import { appUrl } from "@/lib/app-url";
import { requireAuth } from "@/lib/auth";
import { loadPortalContext } from "@/lib/portal/access";
import { isModuleEnabledForWorkspace } from "@/lib/modules/gating";
import { COVERAGES_MODULE_KEY } from "@/lib/coverages/constants";
import {
  listMyApplications,
  listMyPendingAssignments,
  listMyUpcomingAssignments,
  listOpenCallsForPortal,
  loadCollaboratorProfile,
  loadInstitutionName,
} from "@/lib/coverages/repository";
import { perfilHabilitado } from "@/lib/coverages/colaboradores";
import { lugaresLibres, type EstadoDeRol } from "@/lib/coverages/cupos";
import { ASSIGNMENT_LIVE_STATUSES } from "@/lib/coverages/states";
import {
  enlaceGoogleCalendar,
  horarioQueAplica,
  type EventoParaAgendar,
} from "@/lib/coverages/calendario";
import { cuandoLabel } from "@/lib/coverages/convocatoria-en-palabras";
import {
  cuantoFalta,
  queEsperarDeLaPostulacion,
} from "@/lib/coverages/que-esperar";
import { instanteDeHoraLocal } from "@/lib/coverages/hora-local";
import { fechaArgentina, fechaHoraArgentina } from "@/lib/coverages/format";

export const dynamic = "force-dynamic";

/**
 * El portal del voluntario: cuatro bloques, en orden de urgencia para quien los lee.
 *
 * 1. **Lo que viene** — los eventos que ya aceptó. Van primero porque son los únicos con los
 *    que tiene un compromiso tomado: lo demás son cosas que puede mirar o no. Hasta este
 *    cambio este bloque no existía, y aceptar una invitación hacía desaparecer el evento de
 *    la pantalla: la única consulta de asignaciones pedía `status: "INVITADA"`. El voluntario
 *    quedaba con el dato en un correo de dos semanas atrás y en ningún otro lado.
 * 2. Tus invitaciones — tienen plazo, y ahora el plazo se ve.
 * 3. Convocatorias abiertas.
 * 4. Tus postulaciones — con qué sigue, no sólo en qué estado están.
 *
 * Ningún bloque se dibuja vacío: un bloque vacío arriba de la pantalla no aporta nada y
 * compite por atención con lo que sí importa.
 *
 * El enlace de cada tarjeta lleva a `/portal/coberturas/asignacion/[id]`, que es donde se
 * contesta y donde —solo ahí— se muestra el bloque reservado del día.
 */
export default async function PortalCoberturasPage() {
  const user = await requireAuth();
  const context = await loadPortalContext(user.id);
  // callejón: a esta pantalla se llega por el menú del portal, o sea estando adentro, y el menú
  // sólo la ofrece cuando el módulo está encendido (ver `resolvePortalMenu`). Los dos redirects de
  // abajo son el cinturón por si alguien escribe la dirección a mano: quien no es socio de ninguna
  // institución, o cuya institución no usa coberturas, no tiene ninguna lista que mirar acá, y el
  // portal es su lugar. Es distinto del enlace del correo, que trae un `callId` y de quien lo abre
  // no sabemos nada: ahí hay que explicar, y lo hace `SinAccesoAlEnlace`.
  if (!context) redirect("/portal");
  if (
    !(await isModuleEnabledForWorkspace(
      context.workspace.id,
      COVERAGES_MODULE_KEY,
    ))
  ) {
    // callejón: ídem el de arriba.
    redirect("/portal");
  }

  const perfil = await loadCollaboratorProfile({
    workspaceId: context.workspace.id,
    memberId: context.member.id,
  });

  // La llave de todo este portal (ver el plan): sin perfil de colaborador activo, no hay nada
  // que mostrar acá, y se lo decimos con amabilidad en vez de una lista vacía sin explicación.
  if (!perfilHabilitado(perfil)) {
    return (
      <div className="space-y-6">
        <Header />
        <section className="fo-card p-6 text-sm text-[var(--fo-muted)]">
          {/* «Las coberturas de la institución» y no «el evento»: el padrón de voluntarios es de
              la institución, y quien lee esto todavía no tiene ningún evento del que hablar. El
              «quien gestiona» es el de `acceso-por-enlace`, la forma que usa todo el módulo. */}
          Todavía no estás habilitado para anotarte a una cobertura. Hablá con
          quien gestiona las coberturas de la institución si querés sumarte como
          voluntario.
        </section>
      </div>
    );
  }

  /**
   * Un solo «ahora» para toda la pantalla.
   *
   * Es un instante de verdad, y las dos cosas que lo usan lo convierten cada una por su lado:
   * la consulta compara contra `endsAt`, que guarda hora de reloj (lo hace `horaLocalDeAhora`
   * adentro de `listMyUpcomingAssignments`), y `cuantoFalta` compara días de calendario
   * argentinos. Tomarlo dos veces podría dar «hoy» en una tarjeta y «mañana» en la de al lado
   * si la pantalla se dibuja justo a la medianoche.
   */
  const ahora = new Date();

  const [proximos, invitaciones, convocatorias, postulaciones, institucion] =
    await Promise.all([
      listMyUpcomingAssignments({
        workspaceId: context.workspace.id,
        memberId: context.member.id,
        now: ahora,
      }),
      listMyPendingAssignments({
        workspaceId: context.workspace.id,
        memberId: context.member.id,
      }),
      listOpenCallsForPortal({ workspaceId: context.workspace.id, perfil }),
      listMyApplications({
        workspaceId: context.workspace.id,
        memberId: context.member.id,
      }),
      loadInstitutionName({
        workspaceId: context.workspace.id,
        workspaceName: context.workspace.name,
      }),
    ]);

  const base = appUrl();

  return (
    <div className="space-y-8">
      <Header />

      {proximos.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Lo que viene</h2>
          <ul className="space-y-3">
            {proximos.map((a) => {
              // El horario de esta persona, resuelto en un solo lugar: ver `horarioQueAplica`.
              const { empieza, termina } = horarioQueAplica(a.role, a.coverage);
              const donde = [a.coverage.addressLine, a.coverage.city]
                .filter((parte) => parte?.trim())
                .join(", ");
              const evento: EventoParaAgendar = {
                assignmentId: a.id,
                institucion,
                tituloCobertura: a.coverage.title,
                rol: a.role.name,
                empieza,
                termina,
                direccion: a.coverage.addressLine,
                ciudad: a.coverage.city,
                queLlevar: a.role.equipmentRequired,
                enlaceAsignacion: base
                  ? `${base}/portal/coberturas/asignacion/${a.id}`
                  : "",
              };
              return (
                <li key={a.id} className="fo-card space-y-2 p-4">
                  {/* Cuánto falta en palabras y primero: es lo que se mira de un vistazo. */}
                  <p className="text-xs font-semibold uppercase tracking-wide text-[var(--fo-accent)]">
                    {cuantoFalta(empieza, termina, ahora)}
                  </p>
                  <p className="font-medium">
                    {a.role.name} — {a.coverage.title}
                  </p>
                  {/* `cuandoLabel` repite la fecha cuando la actividad termina otro día: una
                      cobertura del 12 al 14 no puede leerse como si fuera de un solo día. */}
                  <p className="text-sm text-[var(--fo-muted)]">
                    {cuandoLabel(empieza, termina)}
                  </p>
                  {donde ? (
                    <p className="text-sm text-[var(--fo-muted)]">{donde}</p>
                  ) : null}
                  <BotonesDeCalendario
                    enlaceGoogle={enlaceGoogleCalendar(evento)}
                    enlaceIcs={`/portal/coberturas/asignacion/${a.id}/calendario`}
                  />
                  <Link
                    href={`/portal/coberturas/asignacion/${a.id}`}
                    className="fo-btn fo-btn-primary min-h-11 text-sm"
                  >
                    Ver la dirección y qué llevar
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {invitaciones.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Tus invitaciones</h2>
          <ul className="space-y-3">
            {invitaciones.map((a) => {
              /**
               * El plazo, a la vista y sin bloquear nada.
               *
               * `respondBy` no se valida en ninguna parte del código: el plazo es blando a
               * propósito, porque del otro lado hay una persona que se ofrece gratis. Pero sin
               * verlo nadie contesta — «esperamos tu respuesta» no le pone fecha a nada.
               *
               * Si ya pasó, tampoco se le dice «llegaste tarde»: se le pide que conteste igual.
               * Puede que el equipo ya esté completo —y por eso no promete nada—, pero también
               * puede que falte justo esa persona.
               *
               * Hay invitaciones en producción sin plazo cargado, y para esas queda la frase que
               * estaba.
               */
              const textoDelPlazo = a.respondBy
                ? leerSiYaPaso(a.respondBy, ahora)
                  ? `El plazo era el ${fechaHoraArgentina(a.respondBy)}. Si todavía podés ir, contestá.`
                  : `Contestá antes del ${fechaHoraArgentina(a.respondBy)}.`
                : "Te invitamos a participar y esperamos tu respuesta.";
              return (
                <li key={a.id} className="fo-card space-y-2 p-4">
                  <p className="font-medium">
                    {a.role.name} — {a.coverage.title}
                  </p>
                  <p className="text-sm text-[var(--fo-muted)]">
                    {fechaHoraArgentina(a.coverage.startsAt)}
                    {a.coverage.city ? ` · ${a.coverage.city}` : ""}
                  </p>
                  <p className="text-sm">{textoDelPlazo}</p>
                  <Link
                    href={`/portal/coberturas/asignacion/${a.id}`}
                    className="fo-btn fo-btn-primary min-h-11 text-sm"
                  >
                    Ver y responder
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {/* Las galerías van arriba de las convocatorias: son el trabajo ya hecho, y es lo que el
          voluntario viene a mirar más seguido que a anotarse de nuevo. El bloque está siempre,
          incluso sin galerías todavía: la pantalla de adentro explica qué va a aparecer ahí. */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Galerías</h2>
        <div className="fo-card space-y-2 p-4">
          <p className="text-sm">
            Las fotos de las coberturas de tu institución. Las que cubriste vos van primero, y las
            del resto del equipo las podés mirar también.
          </p>
          <Link
            href="/portal/coberturas/galerias"
            className="fo-btn fo-btn-primary min-h-11 text-sm"
          >
            Ver las galerías
          </Link>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Convocatorias abiertas</h2>
        {convocatorias.length === 0 ? (
          <p className="fo-card p-6 text-sm text-[var(--fo-muted)]">
            Por ahora no hay ninguna convocatoria abierta. Cuando se publique
            una la vas a ver acá.
          </p>
        ) : (
          <ul className="space-y-3">
            {convocatorias.map((c) => {
              const estados: EstadoDeRol[] = c.coverage.roles.map((r) => ({
                vacancies: r.vacancies,
                asignadasVivas: r.assignments.filter((a) =>
                  (ASSIGNMENT_LIVE_STATUSES as readonly string[]).includes(
                    a.status,
                  ),
                ).length,
                asignadasAceptadas: 0, // no hace falta acá: esta lista solo cuenta lugares libres
              }));
              const libres = estados.reduce(
                (total, e) => total + lugaresLibres(e),
                0,
              );
              return (
                <li key={c.id} className="fo-card space-y-2 p-4">
                  <p className="font-medium">{c.title}</p>
                  <p className="text-sm text-[var(--fo-muted)]">
                    {fechaArgentina(c.coverage.startsAt)}
                    {c.coverage.city ? ` · ${c.coverage.city}` : ""}
                  </p>
                  <p className="text-sm">
                    {libres > 0
                      ? `${libres} ${libres === 1 ? "lugar libre" : "lugares libres"}`
                      : "El equipo ya está completo, pero podés anotarte como suplente."}
                  </p>
                  <Link
                    href={`/portal/coberturas/${c.id}`}
                    className="fo-btn fo-btn-primary min-h-11 text-sm"
                  >
                    Ver y anotarme
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Tus postulaciones</h2>
        {postulaciones.length === 0 ? (
          <p className="text-sm text-[var(--fo-muted-soft)]">
            Todavía no te anotaste a ninguna.
          </p>
        ) : (
          <ul className="space-y-3">
            {postulaciones.map((p) => (
              <li key={p.id} className="fo-card space-y-1 p-4">
                <p className="font-medium">
                  {p.role.name} — {p.call.title}
                </p>
                <p className="text-sm text-[var(--fo-muted)]">
                  {fechaArgentina(p.call.coverage.startsAt)}
                  {p.call.coverage.city ? ` · ${p.call.coverage.city}` : ""}
                </p>
                {/* Qué sigue, no en qué estado está: «Recibida» no contesta la pregunta con la
                    que esta persona abrió la pantalla. Ver `lib/coverages/que-esperar.ts`. */}
                <p className="text-sm">
                  {queEsperarDeLaPostulacion(p.status, p.createdAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/**
 * Si un plazo de respuesta ya pasó.
 *
 * `respondBy` guarda hora de reloj argentina y `ahora` es un instante, así que se compara con
 * el instante que le corresponde a ese reloj. Compararlos crudos corre el corte tres horas:
 * un plazo que vence a las 23 aparecería vencido a las 20.
 */
function leerSiYaPaso(plazoHoraDeReloj: Date, ahoraInstante: Date): boolean {
  return (
    instanteDeHoraLocal(plazoHoraDeReloj).getTime() < ahoraInstante.getTime()
  );
}

function Header() {
  return (
    <header className="space-y-2">
      <h1 className="text-2xl font-semibold tracking-tight">Coberturas</h1>
      <p className="text-sm leading-relaxed text-[var(--fo-muted)]">
        Anotate como voluntario a las actividades que necesitan gente.
      </p>
    </header>
  );
}
