import { appUrl } from "@/lib/app-url";
import { requireAuth } from "@/lib/auth";
import { resolverEnlaceDeInvitacion } from "@/lib/coverages/acceso-por-enlace-server";
import {
  armarIcsDeCobertura,
  type EventoParaAgendar,
} from "@/lib/coverages/calendario";
import { loadMyAssignment } from "@/lib/coverages/repository";
import { ASSIGNMENT_LIVE_STATUSES } from "@/lib/coverages/states";

/**
 * El evento de una cobertura como archivo de calendario, para importarlo al teléfono:
 * `/portal/coberturas/asignacion/<id>/calendario`.
 *
 * **Los controles son los mismos que los de la pantalla, en el mismo orden**
 * (`../page.tsx`): `requireAuth()`, después `resolverEnlaceDeInvitacion` —que resuelve la
 * institución desde el enlace y no desde la cookie de la persona—, después `loadMyAssignment`,
 * que filtra por `memberId` y `workspaceId` en el mismo `where`.
 *
 * No es una formalidad: el archivo lleva adentro la dirección del evento y el horario del rol.
 * Una ruta que lo sirviera con sólo tener sesión convertiría el control de la pantalla en un
 * adorno —alcanzaría con pedir `/calendario` en vez de la página para leer dónde es el evento de
 * otra persona—.
 *
 * **Todo lo que la pantalla manda a `notFound()` acá es un 404 con cuerpo vacío, y `SIN_ACCESO`
 * también.** Una ruta no dibuja la pantalla de explicación, y decirle «no existe» a quien no
 * tiene acceso no le revela nada que no supiera.
 *
 * **El cuarto control:** si el estado de la asignación no está en `ASSIGNMENT_LIVE_STATUSES`,
 * 404. Es el mismo criterio que la variable `sigueEnElEquipo` de la pantalla: quien dijo «esta
 * vez no puedo», o a quien cancelaron, no se baja el evento. El enlace le sigue llegando por
 * WhatsApp y lo puede abrir dos semanas después.
 *
 * **El bloque reservado del día no sale por acá**, y eso lo verifica una prueba
 * (`lib/coverages/calendario-con-permiso.test.ts`), que busca el nombre de esa columna en este
 * archivo y falla si aparece — por eso no se la nombra ni en estos comentarios. Lo decide
 * `calendario.ts`, con el motivo: en cuanto el voluntario importa el archivo, el texto queda en
 * los servidores de Google o de Apple, y el teléfono de emergencia y el contacto del día son
 * datos de terceros. En su lugar va el enlace a esta misma pantalla, que sí controla quién mira.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

function noEncontrado(): Response {
  return new Response(null, {
    status: 404,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET(_req: Request, { params }: Ctx) {
  const user = await requireAuth();
  const { id } = await params;

  const enlace = await resolverEnlaceDeInvitacion({
    userId: user.id,
    assignmentId: id,
  });
  if (enlace.estado === "NO_EXISTE") return noEncontrado();
  if (enlace.estado === "SIN_ACCESO") return noEncontrado();

  const asignacion = await loadMyAssignment({
    workspaceId: enlace.workspaceId,
    memberId: enlace.member.id,
    assignmentId: id,
  });
  if (!asignacion) return noEncontrado();

  if (
    !(ASSIGNMENT_LIVE_STATUSES as readonly string[]).includes(asignacion.status)
  ) {
    return noEncontrado();
  }

  const { coverage, role } = asignacion;

  /**
   * El horario que se agenda: el del rol si lo tiene, si no el de la cobertura.
   *
   * **Cada punta por su lado, a propósito.** Las dos columnas del rol son nulas por separado:
   * un rol puede tener cargado el inicio y no el fin. Resolverlas juntas —«si el rol tiene
   * horario, uso los dos»— dejaría el evento sin hora de fin, y un calendario sin `DTEND` lo
   * dibuja como un bloque de un día entero.
   */
  const evento: EventoParaAgendar = {
    assignmentId: asignacion.id,
    institucion: enlace.institucion,
    tituloCobertura: coverage.title,
    rol: role.name,
    empieza: role.startsAt ?? coverage.startsAt,
    termina: role.endsAt ?? coverage.endsAt,
    direccion: coverage.addressLine,
    ciudad: coverage.city,
    queLlevar: role.equipmentRequired,
    // Sin `appUrl()` configurada no se puede armar una dirección absoluta, y una relativa no
    // sirve dentro de un calendario. El archivo sale igual, sin esa línea.
    enlaceAsignacion: appUrl()
      ? `${appUrl()}/portal/coberturas/asignacion/${asignacion.id}`
      : "",
  };

  return new Response(armarIcsDeCobertura(evento, new Date()), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      // Un nombre estable y sin datos de nadie: el archivo se baja y se importa, nadie lo
      // archiva por su nombre.
      "Content-Disposition": 'attachment; filename="cobertura.ics"',
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
