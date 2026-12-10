import "server-only";
import { isModuleEnabledForWorkspace } from "@/lib/modules/gating";
import {
  nombreDeLaInstitucion,
  puedeAbrirLaConvocatoria,
  puedeAbrirLaInvitacion,
  type MotivoDelEnlace,
} from "./acceso-por-enlace";
import { perfilHabilitado } from "./colaboradores";
import { COVERAGES_MODULE_KEY } from "./constants";
import {
  loadAssignmentInstitutionForLink,
  loadCallInstitutionForLink,
  loadCollaboratorProfile,
  loadMemberForLink,
} from "./repository";

/**
 * Resolver un enlace de coberturas que llegó por correo: primero la institución, después la
 * persona.
 *
 * **El orden es todo el arreglo.** Antes las dos pantallas empezaban por `loadPortalContext`, que
 * resuelve la institución desde la persona (la cookie del último perfil; si no, su ficha ACTIVE
 * más antigua) y después buscaban la convocatoria dentro de esa institución. El `callId` del
 * enlace nunca decidía nada. Acá la institución sale del enlace y la persona se verifica contra
 * ESA institución.
 *
 * **Sobre la cookie `fotoffice_perfil`.** No se toca, a propósito, y el enlace funciona igual:
 * esta función resuelve el workspace desde el enlace, y las dos acciones del portal
 * (`postularseAction`, `responderInvitacionAction`) hacen lo mismo, así que mirar y anotarse
 * andan sin importar qué institución venga "recordada". Escribirla no era posible desde donde
 * hacía falta —un Server Component no puede escribir cookies en esta versión de Next (ver
 * `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/cookies.md`: sólo una Server
 * Function o un Route Handler)— y hacerlo con un salto extra significaría que abrir un enlace de
 * correo le cambia en silencio, a quien es socia de dos instituciones, cuál ve en TODO su portal.
 * Eso es un efecto que nadie pidió, por una pantalla de la que se va en dos minutos. Lo que queda
 * del desajuste es cosmético —el encabezado del portal puede nombrar la otra institución— y se
 * resuelve donde se nota: la pantalla dice de qué institución es la convocatoria que está
 * mirando.
 */

export type EnlaceSinAcceso = {
  estado: "SIN_ACCESO";
  /** Para nombrarla en la pantalla. Es el nombre que la persona ya leyó en el correo. */
  institucion: string;
  motivo: MotivoDelEnlace;
};

export type EnlaceDeConvocatoria =
  /** Ningún `CoverageCall` con ese id: el enlace está mal o la convocatoria se borró. */
  | { estado: "NO_EXISTE" }
  | EnlaceSinAcceso
  | {
      estado: "OK";
      institucion: string;
      workspaceId: string;
      member: { id: string; firstName: string; lastName: string };
      /**
       * Lo que el perfil de colaborador aporta a la elegibilidad: con qué zonas y especialidades
       * cruzar la visibilidad de la convocatoria (ver `alcance.ts`). Viaja desde acá y no se
       * vuelve a consultar en la pantalla porque este resolvedor ya lo leyó para decidir si
       * puede abrir el enlace: pedirlo de nuevo sería la misma consulta dos veces.
       */
      perfil: { coverageZones: string[]; specialties: string[] };
    };

/**
 * Quién abre `/portal/coberturas/<callId>`.
 *
 * Las consultas no van todas en paralelo a propósito: cada una depende de lo que resolvió la
 * anterior (la institución sale de la convocatoria, la ficha sale de la institución, el perfil
 * sale de la ficha), y cortar en cuanto hay un motivo evita preguntar por un perfil de alguien
 * que no es de la casa.
 */
export async function resolverEnlaceDeConvocatoria(input: {
  userId: number;
  callId: string;
}): Promise<EnlaceDeConvocatoria> {
  const call = await loadCallInstitutionForLink({ callId: input.callId });
  if (!call) return { estado: "NO_EXISTE" };

  const institucion = nombreDeLaInstitucion({
    commercialName: call.workspace.fotofficeBranding?.commercialName,
    workspaceName: call.workspace.name,
  });
  const workspaceId = call.workspaceId;

  const member = await loadMemberForLink({ workspaceId, userId: input.userId });

  // El perfil de colaborador sólo tiene sentido preguntarlo si hay ficha, y la ficha activa es la
  // única que lo puede tener encendido.
  const perfil =
    member && member.status === "ACTIVE"
      ? await loadCollaboratorProfile({ workspaceId, memberId: member.id })
      : null;

  const acceso = puedeAbrirLaConvocatoria({
    institucion,
    moduloEncendido: await isModuleEnabledForWorkspace(workspaceId, COVERAGES_MODULE_KEY),
    estadoEnElPadron: member?.status ?? null,
    perfilActivo: perfilHabilitado(perfil),
    estadoDeLaConvocatoria: call.status,
  });

  if (!acceso.puede) return { estado: "SIN_ACCESO", institucion, motivo: acceso.motivo };

  // `member` no puede ser `null` acá: sin ficha, `puedeAbrirLaConvocatoria` ya devolvió
  // `SIN_FICHA`. El chequeo está igual porque TypeScript no lo sabe y porque un `!` es
  // exactamente la clase de atajo que se vuelve un error en tiempo de ejecución si alguien
  // reordena las reglas.
  if (!member) return { estado: "NO_EXISTE" };

  return {
    estado: "OK",
    institucion,
    workspaceId,
    member: { id: member.id, firstName: member.firstName, lastName: member.lastName },
    // `perfil` no es `null` acá por lo mismo que `member`: sin perfil activo,
    // `puedeAbrirLaConvocatoria` ya cortó. Los `?? []` no son por las dudas: son porque
    // TypeScript no lo sabe, y una lista vacía es además lo que `alcance.ts` interpreta de la
    // manera correcta —«no tiene el dato cargado, que le llegue igual»— si alguna vez pasara.
    perfil: {
      coverageZones: perfil?.coverageZones ?? [],
      specialties: perfil?.specialties ?? [],
    },
  };
}

export type EnlaceDeInvitacion =
  /** No existe, o no es de esta persona: la pantalla no distingue los dos casos. */
  | { estado: "NO_EXISTE" }
  | EnlaceSinAcceso
  | {
      estado: "OK";
      institucion: string;
      workspaceId: string;
      member: { id: string; firstName: string; lastName: string };
    };

/**
 * Quién abre `/portal/coberturas/asignacion/<id>`.
 *
 * La invitación se busca por su id **y** por el `userId` de la sesión en el mismo `where` (ver
 * `loadAssignmentInstitutionForLink`): la de otra persona no aparece y cae en `NO_EXISTE`, igual
 * que antes. Lo que cambia es de dónde sale el workspace: del enlace, no de la cookie.
 */
export async function resolverEnlaceDeInvitacion(input: {
  userId: number;
  assignmentId: string;
}): Promise<EnlaceDeInvitacion> {
  const asignacion = await loadAssignmentInstitutionForLink({
    assignmentId: input.assignmentId,
    userId: input.userId,
  });
  if (!asignacion) return { estado: "NO_EXISTE" };

  const workspace = asignacion.coverage.workspace;
  const institucion = nombreDeLaInstitucion({
    commercialName: workspace.fotofficeBranding?.commercialName,
    workspaceName: workspace.name,
  });
  const workspaceId = asignacion.coverage.workspaceId;

  const acceso = puedeAbrirLaInvitacion({
    institucion,
    moduloEncendido: await isModuleEnabledForWorkspace(workspaceId, COVERAGES_MODULE_KEY),
    estadoEnElPadron: asignacion.member.status,
  });
  if (!acceso.puede) return { estado: "SIN_ACCESO", institucion, motivo: acceso.motivo };

  return {
    estado: "OK",
    institucion,
    workspaceId,
    member: {
      id: asignacion.member.id,
      firstName: asignacion.member.firstName,
      lastName: asignacion.member.lastName,
    },
  };
}
