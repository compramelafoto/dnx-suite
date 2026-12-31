import Link from "next/link";
import { notFound } from "next/navigation";
import { BotonesDeCalendario } from "@/components/coberturas/botones-de-calendario";
import { LugarConfirmado } from "@/components/coberturas/lugar-confirmado";
import { SinAccesoAlEnlace } from "@/components/coberturas/sin-acceso-al-enlace";
import { appUrl } from "@/lib/app-url";
import { requireAuth } from "@/lib/auth";
import { resolverEnlaceDeInvitacion } from "@/lib/coverages/acceso-por-enlace-server";
import { estadoDeLaBaja, textosDeLaBaja } from "@/lib/coverages/baja-voluntario";
import { horarioDelRol } from "@/lib/coverages/convocatoria-en-palabras";
import { loadMyAssignment } from "@/lib/coverages/repository";
import { enlaceParaSubir } from "@/lib/coverages/subida-del-voluntario-server";
import {
  ASSIGNMENT_LIVE_STATUSES,
  assignmentStatusLabel,
} from "@/lib/coverages/states";
import {
  enlaceGoogleCalendar,
  horarioQueAplica,
  type EventoParaAgendar,
} from "@/lib/coverages/calendario";
import { cuandoLabel } from "@/lib/coverages/convocatoria-en-palabras";
import { fechaHoraArgentina } from "@/lib/coverages/format";
import { BajarmeForm } from "./bajarme-form";
import { ResponderForm } from "./responder-form";

export const dynamic = "force-dynamic";

/**
 * La invitación, para que la persona la conteste.
 *
 * Esta pantalla se abre desde el teléfono, con un enlace que llegó por WhatsApp: una columna,
 * los datos que hacen falta para decidir —qué actividad, cuándo, dónde, qué rol— y los dos
 * botones grandes abajo.
 *
 * **Acá y en ningún otro lado se muestra el `privateBriefing`**: el teléfono de emergencia y el
 * contacto del día. Es lo único que la convocatoria pública del portal no muestra (ver
 * `loadCallForPortal`, que a propósito ni lo trae), y se muestra acá porque quien está leyendo
 * esto ya es parte del equipo.
 *
 * `loadMyAssignment` filtra por `memberId` y por `workspaceId` en el mismo `where`: una
 * invitación que no es de esta persona no aparece, y cae en el mismo `notFound()` que un id que
 * no existe. Nadie responde la invitación de otro, y la pantalla tampoco revela que existe.
 *
 * **Este enlace también viajaba mal.** Tenía el mismo defecto que el de la convocatoria: la
 * institución se resolvía desde la persona (`loadPortalContext`: la cookie del último perfil; si
 * no, su ficha ACTIVE más antigua) y la invitación se buscaba dentro de esa institución. A quien
 * es socio de dos instituciones, la invitación de una le daba `notFound()` cuando venía
 * "recordando" la otra: la pantalla le decía que su propia invitación no existe. Ahora el
 * workspace sale del enlace (ver `resolverEnlaceDeInvitacion`) y el filtro por persona sigue
 * siendo el `userId` de la sesión, así que la invitación ajena sigue sin aparecer.
 */
export default async function PortalInvitacionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireAuth();
  const { id } = await params;

  const enlace = await resolverEnlaceDeInvitacion({
    userId: user.id,
    assignmentId: id,
  });
  if (enlace.estado === "NO_EXISTE") notFound();
  if (enlace.estado === "SIN_ACCESO")
    return <SinAccesoAlEnlace motivo={enlace.motivo} />;

  const asignacion = await loadMyAssignment({
    workspaceId: enlace.workspaceId,
    memberId: enlace.member.id,
    assignmentId: id,
  });
  if (!asignacion) notFound();

  const { coverage, role } = asignacion;
  // El horario de ESTE rol, sólo si no es el del evento entero: quien va a ir necesita saber
  // que su tramo es de 12 a 14 y no de 08:30 a 09:30 como dice el renglón de arriba.
  const miHorario = horarioDelRol({
    roleStartsAt: role.startsAt,
    roleEndsAt: role.endsAt,
    coverageStartsAt: coverage.startsAt,
    coverageEndsAt: coverage.endsAt,
  });
  const yaRespondio = asignacion.status !== "INVITADA";

  /**
   * Si esta persona sigue siendo parte del equipo.
   *
   * De esto depende el bloque reservado del día. Quien dijo «esta vez no puedo» —o a quien la
   * coordinación canceló o reemplazó— ya no está en el equipo, y el teléfono de emergencia y el
   * contacto del lugar son datos de terceros que el propio módulo define como "lo ve solamente
   * quien está en el equipo". El enlace le sigue llegando por WhatsApp y lo puede abrir dos
   * semanas después: la pantalla tiene que dejar de mostrárselos.
   */
  const sigueEnElEquipo = (
    ASSIGNMENT_LIVE_STATUSES as readonly string[]
  ).includes(asignacion.status);

  // El horario que se AGENDA: el del rol si tiene uno, si no el del evento. Para la pantalla
  // los dos datos van separados (arriba); un calendario necesita uno solo. Ver `horarioQueAplica`.
  const { empieza, termina } = horarioQueAplica(role, coverage);

  /**
   * Si corresponde ofrecerle «esta vez no voy a poder», y con qué texto.
   *
   * El mismo horario que se agenda: un rol de dos horas dentro de una jornada entera tiene su
   * propio «cuánto falta», y es el que decide si el aviso sale tranquilo o sobre la hora.
   *
   * Esto es por cortesía: esconder el botón cuando no corresponde. Quien decide de verdad es la
   * acción del servidor, que vuelve a llamar a esta misma función con los datos del momento.
   */
  const baja = estadoDeLaBaja({
    assignmentStatus: asignacion.status,
    coverageStatus: coverage.status,
    empieza,
    ahora: new Date(),
  });

  /**
   * El enlace con el que sube sus fotos, si le corresponde.
   *
   * Va contra SmugMug, así que puede tardar o fallar; devuelve el motivo en vez de tirar, y la
   * pantalla simplemente no muestra la sección. Ver `subida-del-voluntario-server.ts`.
   */
  const subida = await enlaceParaSubir({
    workspaceId: enlace.workspaceId,
    assignmentId: asignacion.id,
    estadoDeLaAsignacion: asignacion.status,
  });

  const base = appUrl();
  const evento: EventoParaAgendar = {
    assignmentId: asignacion.id,
    institucion: enlace.institucion,
    tituloCobertura: coverage.title,
    rol: role.name,
    empieza,
    termina,
    direccion: coverage.addressLine,
    ciudad: coverage.city,
    queLlevar: role.equipmentRequired,
    enlaceAsignacion: base
      ? `${base}/portal/coberturas/asignacion/${asignacion.id}`
      : "",
  };

  return (
    <div className="space-y-6">
      <Volver />

      <header className="space-y-2">
        {/* De qué institución es: ver el comentario equivalente en `[callId]/page.tsx`. */}
        <p className="text-xs uppercase tracking-wide text-[var(--fo-muted-soft)]">
          {enlace.institucion}
        </p>
        {/**
         * El encabezado depende de si esta persona ya contestó.
         *
         * Hasta que existió «Lo que viene», a esta pantalla se llegaba sólo desde el correo de
         * invitación, y «Te invitamos a participar» era exacto. Ahora también se llega con el
         * botón «Ver la dirección y qué llevar», y quien lo toca **ya dijo que va**: leer «te
         * invitamos» y «tu rol sería» en condicional lo hace dudar de si su respuesta quedó
         * registrada.
         */}
        <p className="text-sm text-[var(--fo-muted)]">
          {!yaRespondio
            ? "Te invitamos a participar"
            : sigueEnElEquipo
              ? "Vas a cubrir esta actividad"
              : "Ya no estás en el equipo de esta actividad"}
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">
          {coverage.title}
        </h1>
        <p className="text-sm">
          {!yaRespondio
            ? "Tu rol sería: "
            : sigueEnElEquipo
              ? "Tu rol: "
              : "Tu rol era: "}
          <span className="font-medium">{role.name}</span>
        </p>
      </header>

      <section className="fo-card space-y-3 p-5">
        {/* El horario DEL EVENTO. El del rol, cuando es otro, va abajo en «Tu horario»: son
            dos datos distintos y juntarlos dejaba los dos renglones diciendo lo mismo.
            `cuandoLabel` repite la fecha cuando la actividad termina otro día, así que una
            cobertura del 12 al 14 ya no se lee como si fuera de un solo día. */}
        <Dato
          label="Cuándo"
          valor={cuandoLabel(coverage.startsAt, coverage.endsAt)}
        />
        {/*
          La pantalla de quien ya fue invitado: es la que abre el día del evento, camino al
          lugar. El "Cómo llegar" que trae `LugarConfirmado` es justamente eso.
        */}
        <div className="text-sm">
          <span className="text-[var(--fo-muted)]">Dónde: </span>
          <LugarConfirmado
            direccion={
              [coverage.addressLine, coverage.city]
                .filter(Boolean)
                .join(", ") || "—"
            }
            latitude={coverage.latitude}
            longitude={coverage.longitude}
          />
        </div>
        {/*
         * Los tres, no uno. Quien ya quedó asignado es el que va a ir: si hay que llevar flash
         * porque es en un lugar cerrado, es a él a quien más le importa saberlo. Los títulos
         * son los del correo y los de la convocatoria.
         */}
        {miHorario ? <Dato label="Tu horario" valor={miHorario} /> : null}
        {role.equipmentRequired ? (
          <Dato label="Hace falta llevar" valor={role.equipmentRequired} />
        ) : null}
        {role.minExperience ? (
          <Dato label="Experiencia" valor={role.minExperience} />
        ) : null}
        {role.requirements ? (
          <Dato label="Además" valor={role.requirements} />
        ) : null}
        {coverage.instructions ? (
          <Dato label="Instrucciones" valor={coverage.instructions} />
        ) : null}
        {asignacion.respondBy ? (
          <Dato
            label="Avisanos antes de"
            valor={fechaHoraArgentina(asignacion.respondBy)}
          />
        ) : null}
      </section>

      {/**
       * Agendalo: debajo de los datos del evento y sólo para quien sigue en el equipo, la misma
       * regla que la ruta que sirve el archivo (`./calendario/route.ts`). Quien dijo «esta vez no
       * puedo» no necesita el evento en su calendario, y el archivo lleva la dirección adentro.
       */}
      {sigueEnElEquipo ? (
        <section className="fo-card p-5">
          <BotonesDeCalendario
            enlaceGoogle={enlaceGoogleCalendar(evento)}
            enlaceIcs={`/portal/coberturas/asignacion/${asignacion.id}/calendario`}
          />
        </section>
      ) : null}

      {/**
       * Subir las fotos: el enlace va directo a SmugMug.
       *
       * No pasan por FotOffice a propósito. El navegador no puede subirle a SmugMug desde nuestra
       * pantalla (lo rechaza antes de empezar), así que la alternativa sería guardarlas primero en
       * nuestro depósito y mandarlas después: dos viajes por la red y lugar ocupado mientras
       * esperan. Con el enlace de invitados de SmugMug la foto hace un solo viaje.
       */}
      {subida.mostrar ? (
        <section className="fo-card space-y-3 p-5">
          <h2 className="text-base font-semibold">Subí tus fotos</h2>
          <p className="text-sm leading-relaxed">
            Cuando las tengas listas, subilas desde acá. El enlace abre la galería de esta
            actividad y no te pide usuario ni contraseña: entrás y arrastrás las fotos.
          </p>
          <a
            className="fo-btn fo-btn-primary min-h-11 w-full text-sm"
            href={subida.enlace}
            target="_blank"
            rel="noreferrer"
          >
            Subir mis fotos
          </a>
          <p className="text-xs text-[var(--fo-muted)]">
            Vas a poder agregar fotos. Las que subieron los demás no las ves ni las podés borrar.
          </p>
        </section>
      ) : null}

      {sigueEnElEquipo && coverage.call?.privateBriefing ? (
        <section className="fo-card space-y-2 p-5">
          <h2 className="text-base font-semibold">
            Para el día de la actividad
          </h2>
          <p className="whitespace-pre-line text-sm leading-relaxed">
            {coverage.call.privateBriefing}
          </p>
          <p className="text-xs text-[var(--fo-muted)]">
            Esto lo ve solamente quien está en el equipo.
          </p>
        </section>
      ) : null}

      <section className="fo-card space-y-3 p-5">
        {yaRespondio ? (
          // Volver a esta pantalla después de contestar —el enlace de WhatsApp abierto de nuevo
          // al día siguiente— no es un error: se lo dice con calma y con el estado que quedó.
          <>
            <p className="text-sm">Ya respondiste esta invitación.</p>
            <p className="text-sm text-[var(--fo-muted)]">
              Quedó como: {assignmentStatusLabel(asignacion.status)}.
            </p>
            {/*
              La salida que faltaba. Hasta acá, quien había confirmado leía «hablá con quien
              gestiona el evento» y ahí terminaba todo: tenía que escribir por WhatsApp y
              esperar que alguien lo leyera. Cuando ya no corresponde —la actividad empezó, o
              la coordinación lo sacó del equipo— vuelve a aparecer esa frase, que ahí sí es
              la única respuesta honesta.
            */}
            {baja.puede ? (
              <BajarmeForm
                assignmentId={asignacion.id}
                textos={textosDeLaBaja(baja.sobreLaHora)}
              />
            ) : (
              <p className="text-sm text-[var(--fo-muted)]">
                Si te cambió algo, hablá con quien gestiona el evento.
              </p>
            )}
          </>
        ) : (
          <>
            <h2 className="text-base font-semibold">¿Podés venir?</h2>
            <p className="text-sm text-[var(--fo-muted)]">
              Si no podés, avisanos: dejamos el lugar libre para otra persona y
              no pasa nada.
            </p>
            <ResponderForm assignmentId={asignacion.id} />
          </>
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
