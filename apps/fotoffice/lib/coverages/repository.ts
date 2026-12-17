import "server-only";
import { Prisma, prisma } from "@repo/db";
import {
  leAlcanzaLaConvocatoria,
  type AlcanceDeConvocatoria,
  type PerfilParaAlcance,
} from "./alcance";
import type { ParsedCollaboratorProfile } from "./colaboradores";
import type {
  MembresiaParaCoordinar,
  RolAsignadoParaCoordinar,
} from "./coordinador";
import { CALL_NOTICE_MAX_RECIPIENTS } from "./constants";
import { nombreDeLaInstitucion } from "./acceso-por-enlace";
import { horaLocalDeAhora } from "./hora-local";
import {
  DEFAULT_COVERAGE_SETTINGS,
  type CoverageSettingsShape,
} from "./settings";
import {
  INBOX_FILTERS,
  whereForFilter,
  type InboxFilterKey,
} from "./inbox-filters";
import { PUBLIC_FORM_WINDOW_MINUTES } from "./rate-limit";
import {
  ASSIGNMENT_COVERED_STATUSES,
  COVERAGE_LIVE_STATUSES,
  REQUEST_LIVE_STATUSES,
} from "./states";
import { hashTrackingToken } from "./tracking-token";

/**
 * Todas las consultas del módulo, en un solo lugar.
 *
 * **Regla sin excepciones: cada consulta lleva `workspaceId`.** No alcanza con que la pantalla
 * ya lo haya resuelto; una consulta sin él acá es una fuga esperando a que alguien la use
 * desde otra pantalla. `lib/coverages/aislamiento.test.ts` lo verifica sobre el código fuente.
 */

/** La configuración del workspace, o los valores por omisión si nunca se tocó. */
export async function loadSettings(
  workspaceId: string,
): Promise<CoverageSettingsShape> {
  const fila = await prisma.coverageSettings.findUnique({
    where: { workspaceId },
  });
  if (!fila) return DEFAULT_COVERAGE_SETTINGS;
  return {
    moduleLabel: fila.moduleLabel,
    termRequest: fila.termRequest,
    termCollaborator: fila.termCollaborator,
    termRequester: fila.termRequester,
    termCall: fila.termCall,
    assignmentMode: fila.assignmentMode,
    requiresApproval: fila.requiresApproval,
    requiresCoordinatorConfirmation: fila.requiresCoordinatorConfirmation,
    reinforcementThresholdMinutes: fila.reinforcementThresholdMinutes,
    recommendedCollaborators: fila.recommendedCollaborators,
    roleTemplates: fila.roleTemplates,
    specialties: fila.specialties,
    zones: fila.zones,
    publicFormEnabled: fila.publicFormEnabled,
    publicFormIntro: fila.publicFormIntro,
    publicFormOutro: fila.publicFormOutro,
    requestFormHidden: fila.requestFormHidden,
    requestFormRequired: fila.requestFormRequired,
    consentTextVersion: fila.consentTextVersion,
    trackingLinkTtlDays: fila.trackingLinkTtlDays,
    notifyEmails: fila.notifyEmails,
    googleCalendarEnabled: fila.googleCalendarEnabled,
    googleCalendarId: fila.googleCalendarId,
    googleCalendarSyncAt: fila.googleCalendarSyncAt,
    googleCalendarSyncError: fila.googleCalendarSyncError,
  };
}

export async function listRequests(input: {
  workspaceId: string;
  filter: string;
  now?: Date;
}) {
  return prisma.coverageRequest.findMany({
    where: {
      workspaceId: input.workspaceId,
      ...whereForFilter(input.filter, input.now ?? new Date()),
    },
    select: {
      id: true,
      publicCode: true,
      eventTitle: true,
      startsAt: true,
      endsAt: true,
      city: true,
      status: true,
      priority: true,
      createdAt: true,
      /*
        Lo que necesitan los atajos de cada fila (ver `acciones-rapidas.ts`): los tres teléfonos
        posibles, el punto confirmado, y las coberturas con el estado de sus entregas.

        Las entregas se traen con `select` y no enteras: de las once columnas que tiene cada una
        acá sólo importan dos, y en una bandeja de doscientas filas eso es la diferencia entre
        traer lo que se usa y traer todo por si acaso.
      */
      onSitePhone: true,
      contactPhone: true,
      latitude: true,
      longitude: true,
      client: {
        select: { businessName: true, firstName: true, lastName: true, phone: true },
      },
      coverages: {
        select: {
          id: true,
          deliverables: { select: { kind: true, externalAlbumKey: true, url: true } },
        },
        orderBy: { startsAt: "asc" },
      },
    },
    orderBy: [{ startsAt: "asc" }, { createdAt: "desc" }],
    take: 200,
  });
}

/**
 * Cuántos pedidos hay en cada pestaña de la bandeja.
 *
 * Existe porque sin esto la bandeja miente por omisión: una institución con sesenta y pico de
 * pedidos cerrados y uno vivo entra, cae en «Nuevas» —que está vacía— y no tiene forma de
 * saber que el único que importa está dos pestañas más allá. El número es lo que evita abrir
 * las siete para encontrarlo.
 *
 * Se cuenta con **el mismo `whereForFilter` que arma la lista** (ver `inbox-filters.ts`). Si
 * cada uno armara su propio criterio, el número dejaría de corresponderse con lo que se ve y
 * nadie se enteraría hasta contar a mano.
 *
 * Un solo `now` para las siete: dos de las pestañas dependen de la fecha, y tomar la hora
 * dentro de cada cuenta abriría la puerta a que un pedido caiga en «urgentes» y no en
 * «próximas» por unos milisegundos de diferencia entre dos consultas.
 *
 * Las siete van en un `$transaction`, que Prisma manda en una sola ida a la base.
 */
export async function countRequestsByFilter(input: {
  workspaceId: string;
  now?: Date;
}): Promise<Record<InboxFilterKey, number>> {
  const ahora = input.now ?? new Date();

  const cuentas = await prisma.$transaction(
    INBOX_FILTERS.map((f) =>
      prisma.coverageRequest.count({
        where: {
          workspaceId: input.workspaceId,
          ...whereForFilter(f.key, ahora),
        },
      }),
    ),
  );

  return Object.fromEntries(
    INBOX_FILTERS.map((f, i) => [f.key, cuentas[i] ?? 0]),
  ) as Record<InboxFilterKey, number>;
}

/** La ficha completa. Devuelve `null` si esa solicitud es de otro workspace. */
export async function loadRequest(input: { workspaceId: string; id: string }) {
  return prisma.coverageRequest.findFirst({
    where: { id: input.id, workspaceId: input.workspaceId },
    include: {
      client: true,
      consents: true,
      coverages: {
        orderBy: { startsAt: "asc" },
        // Las entregas, sólo para saber si alguna galería ya se puede mirar: con eso la ficha
        // ofrece «Ver la galería» arriba, en vez de obligar a entrar a la cobertura y bajar.
        include: { deliverables: { select: { kind: true, externalAlbumKey: true, url: true } } },
      },
    },
  });
}

/**
 * La solicitud detrás de un enlace de seguimiento.
 *
 * Busca por el hash y **no** por el token crudo, que nunca se guardó.
 *
 * No filtra por workspace a propósito: el token ES la credencial y no sabe de qué institución
 * es. Quien lo tiene ve esa solicitud y ninguna otra.
 *
 * `select` explícito, campo por campo, en vez de `include` sobre la fila entera: esta es la
 * consulta detrás de una pantalla pública sin cuenta, así que lo que no se trae acá no se
 * puede filtrar por accidente el día que alguien pase esta fila a un componente cliente o a
 * un registro. Nada de `coordinatorUserId`, `priority` ni ningún otro campo interno.
 */
export async function findByTrackingToken(rawToken: string) {
  // aislamiento: el token ES la credencial y no sabe de qué institución es (ver arriba).
  return prisma.coverageRequest.findUnique({
    where: { tokenHash: hashTrackingToken(rawToken) },
    select: {
      id: true,
      workspaceId: true,
      publicCode: true,
      eventTitle: true,
      startsAt: true,
      status: true,
      rejectionReason: true,
      infoRequested: true,
      tokenExpiresAt: true,
      tokenRevokedAt: true,
      client: { select: { businessName: true } },
    },
  });
}

/**
 * Cuántos envíos hubo desde este correo o desde este origen en la ventana.
 *
 * Se cuenta sobre `CoverageRequest`, sin tabla nueva: las filas que queremos limitar son
 * exactamente las que ya se guardan.
 *
 * El `OR` entre correo y origen comparte el cupo entre los dos criterios, y eso tiene dos
 * costados imperfectos, aceptados a propósito para esta etapa:
 * - Falso positivo: dos organizaciones detrás del mismo origen (misma red, mismo dispositivo)
 *   se gastan el cupo entre sí. Alguien que nunca envió nada puede quedar frenado por un envío
 *   ajeno.
 * - Evasión: si `originHash` es `null` (sin sal configurada, ver `hashOrigen`), cambiar de
 *   correo en cada envío evade el límite por completo.
 * Se acepta igual porque el tope de 3 por hora es alto para una organización real (no lo va a
 * rozar) y bajo para un envío automático (lo corta enseguida). Afinar esto de verdad requeriría
 * identificar a quien envía, que es justo el dato que este formulario público evita pedir.
 */
export async function countRecentSubmissions(input: {
  workspaceId: string;
  email: string;
  originHash: string | null;
  now?: Date;
}): Promise<number> {
  const desde = new Date(
    (input.now ?? new Date()).getTime() -
      PUBLIC_FORM_WINDOW_MINUTES * 60 * 1000,
  );
  return prisma.coverageRequest.count({
    where: {
      workspaceId: input.workspaceId,
      createdAt: { gte: desde },
      OR: [
        { client: { email: input.email } },
        ...(input.originHash
          ? [{ consents: { some: { sourceHash: input.originHash } } }]
          : []),
      ],
    },
  });
}

/** Si ya hay una solicitud viva del mismo correo para la misma fecha. */
export async function findDuplicateRequest(input: {
  workspaceId: string;
  email: string;
  startsAt: Date;
}) {
  return prisma.coverageRequest.findFirst({
    where: {
      workspaceId: input.workspaceId,
      startsAt: input.startsAt,
      status: { in: [...REQUEST_LIVE_STATUSES] },
      client: { email: input.email },
    },
    select: { id: true, publicCode: true },
  });
}

/**
 * Los socios del workspace, con su perfil de colaborador si lo tienen.
 *
 * Alimenta la pantalla de administración (`/coberturas/colaboradores`): de ahí sale a quién
 * marcar como colaborador activo. Trae TODOS los socios, no solo los que ya tienen perfil —
 * la pantalla necesita poder ofrecerle el alta a alguien que todavía nunca se tocó— y por eso
 * la consulta es sobre `Member`, no sobre `CoverageCollaboratorProfile`.
 */
export async function listCollaborators(input: { workspaceId: string }) {
  return prisma.member.findMany({
    where: { workspaceId: input.workspaceId },
    select: {
      id: true,
      memberNumber: true,
      firstName: true,
      lastName: true,
      email: true,
      city: true,
      status: true,
      coverageProfile: {
        select: {
          active: true,
          homeCity: true,
          coverageZones: true,
          maxTravelKm: true,
          transport: true,
          equipment: true,
          specialties: true,
          experienceLevel: true,
          acceptsUrgent: true,
          notes: true,
        },
      },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
}

/**
 * La ficha de una cobertura: sus roles (con sus asignaciones vivas, para calcular cupos con
 * `lib/coverages/cupos.ts`), su convocatoria si ya la tiene, y los datos mínimos de la
 * solicitud de la que salió, para el enlace de "volver". Devuelve `null` si esa cobertura es de
 * otro workspace.
 *
 * Por cada rol vienen sus asignaciones (para calcular lugares libres) y sus postulaciones con
 * el mensaje que escribió cada persona: de ahí sale la pantalla donde la coordinación elige el
 * equipo. Los dos con el nombre del socio, porque una lista de identificadores no le sirve a
 * nadie para decidir.
 */
export async function loadCoverage(input: {
  workspaceId: string;
  coverageId: string;
}) {
  return prisma.coverage.findFirst({
    where: { id: input.coverageId, workspaceId: input.workspaceId },
    include: {
      /**
       * `showcaseScope` y `otherCoverage` viajan con la cobertura porque los necesita quien la
       * va a cubrir, no sólo quien evaluó el pedido: lo que la organización autorizó a difundir
       * decide qué se puede publicar después, y saberlo recién al leer la ficha de la solicitud
       * —otra pantalla, otro clic— es saberlo tarde. Es el mismo `findFirst` de siempre, con dos
       * campos más en su `select`: no agrega una consulta ni cambia a qué filas alcanza.
       */
      request: {
        select: {
          id: true,
          publicCode: true,
          eventTitle: true,
          status: true,
          showcaseScope: true,
          otherCoverage: true,
          // Los dos textos con los que se arma el aviso a los voluntarios: de qué se trata y
          // cuál es el momento que no se puede perder. La ficha los usa para el texto que la
          // coordinación copia al grupo, y son dos columnas más en el mismo `select`.
          eventDescription: true,
          keyMoments: true,
          // El contacto del día y quién pide, para el encabezado de la ficha: ésta es la
          // pantalla que mira quien va a cubrir, y el teléfono de quien recibe es el dato que
          // se busca en la puerta del lugar. Antes había que saltar a la ficha del pedido.
          onSitePhone: true,
          contactPhone: true,
          client: {
            select: { id: true, businessName: true, firstName: true, lastName: true },
          },
        },
      },
      roles: {
        orderBy: { createdAt: "asc" },
        include: {
          assignments: {
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              status: true,
              origin: true,
              memberId: true,
              member: { select: { firstName: true, lastName: true } },
            },
          },
          applications: {
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              status: true,
              message: true,
              createdAt: true,
              memberId: true,
              member: { select: { firstName: true, lastName: true } },
            },
          },
        },
      },
      call: true,
    },
  });
}

/**
 * Todo lo que hace falta para saber quiénes pueden coordinar una cobertura de esta institución.
 *
 * Devuelve filas crudas y **no decide nada**: quién puede lo resuelve `candidatosACoordinar`
 * (`lib/coverages/coordinador.ts`) con `resolveModuleAction`, la misma función que usa el guard
 * de la pantalla. Partirlo así evita el error clásico de este módulo: una lista que ofrece a
 * alguien a quien el guard después le niega la acción.
 *
 * Las dos consultas llevan `workspaceId` en su `where` de primer nivel, y la de los roles lo
 * lleva además en `role` y en `member`: un rol de otra institución, o una ficha de socio de otra
 * institución, nunca cuentan. Es el mismo `where` de `loadAssignments` en
 * `lib/permissions/module-access.ts`, pero para todo el padrón de una vez en lugar de una persona.
 *
 * No filtra las asignaciones revocadas ni vencidas: la regla las necesita para decidir (una
 * revocada ya no da la acción, pero sí cambia el camino que sigue `resolveModuleAction`), igual
 * que en `loadAssignments`.
 */
export async function loadCoordinationRoster(input: { workspaceId: string }) {
  const membresias = await prisma.workspaceMembership.findMany({
    where: { workspaceId: input.workspaceId },
    select: {
      userId: true,
      role: true,
      user: { select: { name: true, email: true } },
    },
  });

  let rolesAsignados: RolAsignadoParaCoordinar[] = [];

  try {
    const filas = await prisma.workspaceRoleAssignment.findMany({
      where: {
        workspaceId: input.workspaceId,
        role: { workspaceId: input.workspaceId },
        // Las dos formas de llegar a una persona (§12.1.4): la asignación directa a su cuenta, o
        // su ficha de socio en ESTA institución. Pedir el `workspaceId` del socio acá es lo que
        // hace que la fila que llega por ese camino no pueda ser de otra institución.
        OR: [
          { userId: { not: null } },
          { member: { workspaceId: input.workspaceId } },
        ],
      },
      select: {
        userId: true,
        startsAt: true,
        endsAt: true,
        revokedAt: true,
        member: { select: { userId: true } },
        role: {
          select: {
            permissions: {
              select: { moduleKey: true, level: true, actions: true },
            },
          },
        },
      },
    });
    rolesAsignados = filas.map((f) => ({
      userId: f.userId,
      memberUserId: f.member?.userId ?? null,
      startsAt: f.startsAt,
      endsAt: f.endsAt,
      revokedAt: f.revokedAt,
      permissions: f.role.permissions,
    }));
  } catch (e) {
    // Mismo criterio que `loadAssignments`: P2021 es "la tabla no existe" y P2022 "falta una
    // columna", y las dos pasan en una base donde todavía no se aplicó el SQL de los roles. Sin
    // asignaciones, la lista queda con dueño y administradores —que coordinan por su rol— en
    // lugar de romper la ficha entera con un error 500.
    if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      (e.code === "P2021" || e.code === "P2022")
    ) {
      rolesAsignados = [];
    } else {
      throw e;
    }
  }

  const filasDeMembresia: MembresiaParaCoordinar[] = membresias.map((m) => ({
    userId: m.userId,
    role: m.role,
    name: m.user.name,
    email: m.user.email,
  }));

  return { membresias: filasDeMembresia, rolesAsignados };
}

/**
 * Cómo se llama quien coordina esta cobertura, para la ficha y para el correo.
 *
 * Se lee por `WorkspaceMembership` y no por `User` a propósito: así la consulta lleva
 * `workspaceId` y, de paso, un `coordinatorUserId` que quedó apuntando a alguien que ya no
 * pertenece a la institución devuelve `null` en vez de su nombre. `Coverage.coordinatorUserId`
 * no tiene clave foránea (ver el esquema), así que esa fila huérfana es posible.
 */
export async function loadCoordinatorName(input: {
  workspaceId: string;
  userId: number;
}): Promise<{ name: string | null; email: string } | null> {
  const fila = await prisma.workspaceMembership.findFirst({
    where: { workspaceId: input.workspaceId, userId: input.userId },
    select: { user: { select: { name: true, email: true } } },
  });
  return fila ? fila.user : null;
}

/**
 * Las asignaciones candidatas al recordatorio de tres días, de TODAS las instituciones.
 *
 * La corre la tarea diaria, que no tiene una institución: por eso es la única consulta del módulo
 * sin `workspaceId`, y lo lleva declarado abajo. Devuelve el `workspaceId` de cada fila para que
 * todo lo que pasa después —el correo, la firma, el evento— vaya con el suyo.
 *
 * **El filtro de la base es grueso a propósito.** Acota por el horario de la COBERTURA, pero
 * quien decide es `necesitaRecordatorio` sobre el horario que de verdad aplica (el del rol si lo
 * tiene). SQL no puede expresar ese «el del rol si lo tiene, si no el del evento» sin volverse
 * ilegible, y no hace falta: mirar un día de más trae unas pocas filas que se descartan en
 * memoria. Lo que NO se puede es filtrar de menos, así que el margen va para el lado seguro.
 *
 * **Las fechas son horas de reloj** (ver `hora-local.ts`): los límites se arman con
 * `horaLocalDeAhora`, no con `new Date()`. Comparar crudo daría tres horas de corrimiento y un
 * resultado distinto según dónde corra el servidor.
 *
 * Sólo trae a quien tiene correo cargado: no hay a dónde escribirle, y devolverlo haría que quien
 * llama filtre lo mismo de nuevo.
 */
export async function loadAsignacionesParaRecordar(input: {
  /** Cuántas horas para adelante mirar, de `HORAS_DE_AVISO`. */
  horasDeAviso: number;
  tope: number;
}) {
  const ahora = horaLocalDeAhora(new Date());
  const hasta = new Date(ahora.getTime() + (input.horasDeAviso + 24) * 60 * 60 * 1000);

  // aislamiento: la tarea diaria no tiene una institución —su trabajo es justamente recorrer
  // todas— y cada fila devuelve el `workspaceId` con el que se la atiende después.
  return prisma.coverageAssignment.findMany({
    where: {
      status: { in: ["ACEPTADA", "CONFIRMADA"] },
      member: { email: { not: null } },
      coverage: {
        status: { in: [...COVERAGE_LIVE_STATUSES] },
        startsAt: { gte: ahora, lte: hasta },
      },
    },
    select: {
      id: true,
      status: true,
      role: { select: { name: true, startsAt: true, endsAt: true } },
      coverage: {
        select: {
          workspaceId: true,
          title: true,
          status: true,
          startsAt: true,
          endsAt: true,
          city: true,
        },
      },
      member: { select: { firstName: true, email: true } },
    },
    orderBy: { coverage: { startsAt: "asc" } },
    take: input.tope,
  });
}

/**
 * A cuáles de estas asignaciones ya se les mandó el recordatorio.
 *
 * Una sola consulta para todo el lote, no una por fila: la tarea mira decenas de asignaciones por
 * pasada. Lleva los `workspaceId` de las filas candidatas además de sus ids, así que filtra por
 * institución de verdad y no sólo por el id de la asignación.
 */
export async function loadAsignacionesYaRecordadas(input: {
  workspaceIds: readonly string[];
  assignmentIds: readonly string[];
}): Promise<Set<string>> {
  if (input.assignmentIds.length === 0) return new Set();

  const filas = await prisma.coverageEvent.findMany({
    where: {
      workspaceId: { in: [...input.workspaceIds] },
      entityType: "ASSIGNMENT",
      entityId: { in: [...input.assignmentIds] },
      type: "RECORDATORIO_ENVIADO",
    },
    select: { entityId: true },
  });
  return new Set(filas.map((f) => f.entityId));
}

/**
 * La casilla de quien gestiona ESTA cobertura, para avisarle que se liberó un lugar.
 *
 * Dos consultas y no un `include`: `Coverage.coordinatorUserId` no tiene clave foránea (ver el
 * comentario de `loadCoordinatorName`), así que no hay relación por la que entrar. Pasa por
 * `WorkspaceMembership` por la misma razón que aquella: un id que quedó apuntando a alguien que
 * ya no pertenece a la institución devuelve `null` en vez de una dirección a la que escribirle.
 *
 * Devuelve `null` cuando la cobertura no tiene gestor asignado, que es el caso más común: el
 * aviso igual sale, a las casillas de coordinación configuradas.
 */
export async function loadCoverageCoordinatorEmail(input: {
  workspaceId: string;
  coverageId: string;
}): Promise<string | null> {
  const cobertura = await prisma.coverage.findFirst({
    where: { id: input.coverageId, workspaceId: input.workspaceId },
    select: { coordinatorUserId: true },
  });
  if (!cobertura?.coordinatorUserId) return null;

  const gestor = await loadCoordinatorName({
    workspaceId: input.workspaceId,
    userId: cobertura.coordinatorUserId,
  });
  return gestor?.email ?? null;
}

/**
 * Los colaboradores activos del workspace, para ofrecerlos en la invitación directa.
 *
 * Distinta de `listCollaborators`, que trae TODO el padrón porque su pantalla necesita poder
 * darle el alta a quien todavía no tiene perfil. Acá, en cambio, invitar a alguien sin perfil
 * activo es justo lo que `planInvitacionDirecta` rechaza, así que ofrecerlo en la lista sería
 * ofrecer un botón que no puede funcionar.
 */
export async function listActiveCollaborators(input: { workspaceId: string }) {
  return prisma.member.findMany({
    // Las dos condiciones de `participaDeCoberturas`: perfil encendido y socio vigente. Sin la
    // segunda, el desplegable ofrecía a quien se dio de baja hace un año con el perfil olvidado.
    where: {
      workspaceId: input.workspaceId,
      status: "ACTIVE",
      coverageProfile: { active: true },
    },
    select: { id: true, firstName: true, lastName: true, memberNumber: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
}

/**
 * Los colaboradores activos con correo cargado, para avisarles de una convocatoria nueva.
 *
 * Distinta de `listActiveCollaborators`, que alimenta el desplegable de la invitación directa y
 * no necesita el correo de nadie. Acá el correo es el punto, y quien no lo tenga cargado no
 * entra: no hay a dónde escribirle, y devolverlo solo haría que quien llama tenga que filtrar
 * lo mismo de nuevo.
 *
 * **Mira también el estado del socio en el padrón, no solo el perfil de colaborador.** Dar de
 * baja a alguien no le apaga el perfil: sin este filtro, quien se fue de la institución hace un
 * año seguía recibiendo cada convocatoria nueva. El perfil dice "sabe cubrir esto"; el padrón
 * dice "sigue siendo de la casa", y para escribirle hacen falta las dos cosas.
 *
 * **Respeta la visibilidad de la convocatoria**, que es lo que la pantalla de publicar promete
 * cuando dice que el aviso sale a «los colaboradores que la puedan ver». El filtro no se puede
 * hacer en SQL: comparar zonas y especialidades exige ignorar mayúsculas y acentos (ver
 * `alcance.ts`), así que la consulta trae los activos con correo y la regla se aplica acá.
 * Traerlos todos es acotado por definición —son los socios de UNA institución— y era lo que ya
 * costaba el `count` que esta función reemplazó.
 *
 * El orden importa y es este: filtrar por visibilidad PRIMERO, recortar por
 * `CALL_NOTICE_MAX_RECIPIENTS` DESPUÉS. Al revés, el tope se comería a gente que sí
 * correspondía para dejar entrar a gente que no.
 *
 * Devuelve las dos cifras juntas —a quiénes se les escribe y a cuántos alcanzaba la
 * convocatoria— porque son la misma pregunta hecha antes y después del tope. Separadas en dos
 * consultas, como estaban, cualquier filtro nuevo había que acordarse de escribirlo dos veces o
 * el número que se le muestra a la coordinación hablaba de otra gente.
 *
 * El nombre de pila viene para poder saludar por su nombre. Un correo que arranca en el cuerpo,
 * sin saludo, se lee como una circular. El orden por apellido lo hace determinista.
 */
export async function listCollaboratorsForCallNotice(input: {
  workspaceId: string;
  alcance: AlcanceDeConvocatoria;
}): Promise<{
  destinatarios: { id: string; firstName: string; email: string | null }[];
  correspondeA: number;
}> {
  const activos = await prisma.member.findMany({
    where: {
      workspaceId: input.workspaceId,
      status: "ACTIVE",
      coverageProfile: { active: true },
      email: { not: null },
    },
    select: {
      id: true,
      firstName: true,
      email: true,
      coverageProfile: { select: { coverageZones: true, specialties: true } },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });

  const corresponden = activos.filter((m) =>
    leAlcanzaLaConvocatoria(input.alcance, {
      coverageZones: m.coverageProfile?.coverageZones ?? [],
      specialties: m.coverageProfile?.specialties ?? [],
    }),
  );

  return {
    destinatarios: corresponden
      .slice(0, CALL_NOTICE_MAX_RECIPIENTS)
      .map(({ id, firstName, email }) => ({ id, firstName, email })),
    correspondeA: corresponden.length,
  };
}

/**
 * El correo de contacto de la institución, para cuando la configuración del módulo no tiene
 * ninguno cargado (ver `destinatariosDeCoordinacion` en `emails.ts`).
 *
 * Devuelve `null` si el workspace todavía no cargó su branding: ahí no hay a quién avisarle, y
 * quien llama lo registra en vez de inventar un destinatario.
 */
export async function loadWorkspaceContactEmail(input: {
  workspaceId: string;
}): Promise<string | null> {
  const fila = await prisma.fotofficeWorkspaceBranding.findUnique({
    where: { workspaceId: input.workspaceId },
    select: { contactEmail: true },
  });
  return fila?.contactEmail ?? null;
}

/**
 * Lo que hace falta para avisarle a la organización solicitante que su equipo ya está armado.
 *
 * Trae la cobertura y, por ella, la solicitud de la que salió con los datos de contacto del
 * padrón. `requestId` viene porque el enlace de seguimiento vive en la solicitud, no en la
 * cobertura: para mandar ese correo hay que rotar su token (ver `prepararAvisoDeEquipoCompleto`
 * en `equipo-server.ts`).
 *
 * Devuelve `null` si la cobertura es de otro workspace.
 */
export async function loadCoverageParaAvisoDeEquipo(input: {
  workspaceId: string;
  coverageId: string;
}) {
  return prisma.coverage.findFirst({
    where: { id: input.coverageId, workspaceId: input.workspaceId },
    select: {
      id: true,
      title: true,
      startsAt: true,
      city: true,
      request: {
        select: {
          id: true,
          publicCode: true,
          eventTitle: true,
          client: {
            select: {
              email: true,
              businessName: true,
              firstName: true,
              lastName: true,
            },
          },
        },
      },
    },
  });
}

/**
 * Una invitación puntual, para la pantalla donde la persona la responde.
 *
 * El aislamiento es doble y los dos filtros van en el mismo `where`, no en un `if` después de
 * traer la fila: por workspace (vía la cobertura) y por persona (`memberId`). Nadie responde la
 * invitación de otro, y una invitación ajena no vuelve `null` por un chequeo que alguien pueda
 * borrar sin querer: directamente no aparece.
 *
 * Es la única consulta del módulo que trae `privateBriefing` —teléfono de emergencia, contacto
 * del día—: eso es exactamente lo que ve quien ya está invitada y no ve nadie más (ver
 * `loadCallForPortal`, que a propósito no lo trae).
 */
export async function loadMyAssignment(input: {
  workspaceId: string;
  memberId: string;
  assignmentId: string;
}) {
  return prisma.coverageAssignment.findFirst({
    where: {
      id: input.assignmentId,
      memberId: input.memberId,
      coverage: { workspaceId: input.workspaceId },
    },
    select: {
      id: true,
      status: true,
      origin: true,
      respondBy: true,
      // Quien ya quedó asignado es, más que nadie, quien necesita saber qué llevar: es el que
      // va a ir. Mostrarle sólo `requirements` lo dejaba sin el dato del flash.
      role: {
        select: {
          name: true,
          requirements: true,
          equipmentRequired: true,
          minExperience: true,
          // El horario propio del rol, que es el que se agenda en el calendario. Sin esto, el
          // archivo .ics agendaba el horario entero del evento aunque el rol fuera de dos horas.
          startsAt: true,
          endsAt: true,
        },
      },
      coverage: {
        select: {
          title: true,
          // Para saber si todavía corresponde ofrecerle el botón de «esta vez no voy a poder»:
          // de una cobertura ya realizada o cancelada no hay de qué darse de baja (ver
          // `estadoDeLaBaja`).
          status: true,
          startsAt: true,
          endsAt: true,
          addressLine: true,
          city: true,
          // El punto del mapa, para que quien fue invitado pueda abrir "cómo llegar" desde su
          // pantalla en vez de copiar una dirección a mano al teléfono.
          latitude: true,
          longitude: true,
          instructions: true,
          call: {
            select: { id: true, publicSummary: true, privateBriefing: true },
          },
        },
      },
    },
  });
}

/** El perfil de colaborador de un socio puntual. `null` si nunca se creó o es de otro workspace. */
export async function loadCollaboratorProfile(input: {
  workspaceId: string;
  memberId: string;
}) {
  return prisma.coverageCollaboratorProfile.findFirst({
    where: { workspaceId: input.workspaceId, memberId: input.memberId },
  });
}

/**
 * Crea o actualiza el perfil de colaborador de un socio.
 *
 * Antes de escribir nada, verifica que ese `memberId` sea de ESTE workspace. Sin ese chequeo,
 * un `memberId` de otra institución llegado a mano en el `FormData` (el formulario solo ofrece
 * los socios del propio padrón, pero eso es cortesía de la pantalla, no un control) crearía un
 * `CoverageCollaboratorProfile` que cruza instituciones — el `memberId` es `@unique` en el
 * modelo, así que el `where` del `upsert` no puede llevar el aislamiento por sí solo: hace
 * falta esta comprobación antes.
 *
 * Devuelve `null`, sin escribir nada, cuando el socio no es de este workspace.
 */
export async function upsertCollaboratorProfile(input: {
  workspaceId: string;
  memberId: string;
  datos: ParsedCollaboratorProfile;
}) {
  const socio = await prisma.member.findFirst({
    where: { id: input.memberId, workspaceId: input.workspaceId },
    select: { id: true },
  });
  if (!socio) return null;

  return prisma.coverageCollaboratorProfile.upsert({
    where: { memberId: input.memberId, workspaceId: input.workspaceId },
    update: { ...input.datos },
    create: {
      workspaceId: input.workspaceId,
      memberId: input.memberId,
      ...input.datos,
    },
  });
}

/**
 * Enciende o apaga el perfil de colaborador de muchos socios de una sola vez.
 *
 * **Toca `active` y nada más.** No reutiliza `upsertCollaboratorProfile` justamente por eso: esa
 * recibe el formulario entero, y una tanda que le pasara un formulario vacío les borraría a
 * todos las zonas, la ciudad, el transporte, el equipo, las especialidades, el radio y las
 * notas que alguien cargó a mano. Acá el resto de los campos ni se nombran; los que se crean
 * nacen con los valores por omisión del modelo.
 *
 * **Apagar no es borrar.** Quitar a alguien deja la fila con `active: false` y sus datos
 * intactos, para que volver a habilitarlo no signifique cargarlo todo de nuevo.
 *
 * **Dos escrituras, no una por persona.** Un `updateMany` para los que ya tienen fila y un
 * `createMany` para los que no, en vez de ochenta y pico de idas a la base.
 *
 * Los identificadores vienen del navegador, así que adentro de la misma transacción se comprueba
 * cuáles son socios de ESTE workspace y los demás se descartan sin escribirse. El `updateMany`
 * lleva además el `workspaceId` en su propio `where`: si alguna vez se llamara sin planificar,
 * sigue sin poder tocar la fila de otra institución.
 *
 * Devuelve lo que efectivamente se escribió y cuántos identificadores se descartaron por ajenos,
 * para que el resumen hable de lo que pasó y no de lo que se pensaba hacer.
 */
export async function setCollaboratorProfilesActive(input: {
  workspaceId: string;
  /** Socios que ya tienen fila de perfil: se les cambia `active`. */
  actualizar: readonly string[];
  /** Socios sin fila: se les crea una con ese `active`. */
  crear: readonly string[];
  active: boolean;
}): Promise<{ actualizados: number; creados: number; ajenos: number }> {
  const pedidos = [...new Set([...input.actualizar, ...input.crear])];
  if (pedidos.length === 0) return { actualizados: 0, creados: 0, ajenos: 0 };

  return prisma.$transaction(async (tx) => {
    const propios = new Set(
      (
        await tx.member.findMany({
          where: { workspaceId: input.workspaceId, id: { in: pedidos } },
          select: { id: true },
        })
      ).map((s) => s.id),
    );

    const aActualizar = input.actualizar.filter((id) => propios.has(id));
    const aCrear = input.crear.filter((id) => propios.has(id));
    const ajenos = pedidos.length - propios.size;

    const actualizados =
      aActualizar.length === 0
        ? 0
        : (
            await tx.coverageCollaboratorProfile.updateMany({
              where: {
                workspaceId: input.workspaceId,
                memberId: { in: aActualizar },
              },
              data: { active: input.active },
            })
          ).count;

    const creados =
      aCrear.length === 0
        ? 0
        : (
            await tx.coverageCollaboratorProfile.createMany({
              data: aCrear.map((memberId) => ({
                workspaceId: input.workspaceId,
                memberId,
                active: input.active,
              })),
              // Si alguien le creó el perfil a esa persona entre la lectura y la escritura, su
              // fila manda: la tanda no la pisa.
              skipDuplicates: true,
            })
          ).count;

    return { actualizados, creados, ajenos };
  });
}

/**
 * Las convocatorias publicadas de este workspace, para el portal del voluntario.
 *
 * Solo `PUBLICADA`: una convocatoria en borrador, cerrada, vencida o cancelada no tiene nada
 * que ofrecerle a quien busca anotarse — ni siquiera como lectura, porque mostrarla ahí sugiere
 * que se puede hacer algo con ella. Trae los roles con sus asignaciones para que la pantalla
 * calcule cuántos lugares quedan con `lib/coverages/cupos.ts`, sin una segunda vuelta a la base.
 *
 * **Y solo las que le corresponden a esta persona.** `visibility` decide a qué colaboradores se
 * les muestra una convocatoria (ver el esquema), así que el listado se filtra con
 * `alcance.ts` igual que el aviso por correo: una convocatoria «por zona» que apareciera acá a
 * todo el padrón haría que la del correo y la de la pantalla fueran dos reglas distintas.
 */
export async function listOpenCallsForPortal(input: {
  workspaceId: string;
  perfil: PerfilParaAlcance;
}) {
  const abiertas = await prisma.coverageCall.findMany({
    where: { workspaceId: input.workspaceId, status: "PUBLICADA" },
    select: {
      id: true,
      title: true,
      urgency: true,
      visibility: true,
      visibilityValues: true,
      coverage: {
        select: {
          startsAt: true,
          endsAt: true,
          addressLine: true,
          city: true,
          roles: {
            select: {
              vacancies: true,
              assignments: { select: { status: true } },
            },
          },
        },
      },
    },
    orderBy: { coverage: { startsAt: "asc" } },
  });

  return abiertas.filter((c) => leAlcanzaLaConvocatoria(c, input.perfil));
}

/**
 * Las postulaciones de este colaborador, para "tus postulaciones" del portal.
 *
 * El aislamiento acá es doble: por workspace (vía la convocatoria, `CoverageApplication` no
 * tiene la columna directa) y por persona (`memberId`). Sin el segundo filtro, cualquier socio
 * vería las postulaciones de cualquier otro — el cuidado del plan sobre "mis postulaciones" es
 * exactamente este.
 */
export async function listMyApplications(input: {
  workspaceId: string;
  memberId: string;
}) {
  return prisma.coverageApplication.findMany({
    where: {
      memberId: input.memberId,
      call: { workspaceId: input.workspaceId },
    },
    select: {
      id: true,
      status: true,
      createdAt: true,
      role: { select: { name: true } },
      call: {
        select: {
          id: true,
          title: true,
          coverage: { select: { startsAt: true, city: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Las asignaciones de este colaborador que todavía esperan su respuesta: "tus invitaciones".
 *
 * Solo `INVITADA`. `ACEPTADA` y `CONFIRMADA` ya no esperan nada de esta persona, y `RECHAZADA` /
 * `CANCELADA` / `REEMPLAZADA` tampoco: lo que va acá es exactamente lo que tiene un plazo
 * corriendo, que es por lo que este bloque va primero en la pantalla (ver el plan).
 */
export async function listMyPendingAssignments(input: {
  workspaceId: string;
  memberId: string;
}) {
  return prisma.coverageAssignment.findMany({
    where: {
      memberId: input.memberId,
      status: "INVITADA",
      coverage: { workspaceId: input.workspaceId },
    },
    select: {
      id: true,
      createdAt: true,
      // Hasta cuándo hay para contestar. Nadie lo valida —el plazo es blando a propósito—, pero
      // la pantalla tiene que poder decirlo: una invitación sin fecha a la vista no se contesta.
      respondBy: true,
      role: { select: { name: true } },
      coverage: { select: { title: true, startsAt: true, city: true } },
    },
    orderBy: { createdAt: "asc" },
  });
}

/**
 * Los eventos que esta persona ya aceptó y todavía no terminaron: el bloque «Lo que viene» del
 * portal del voluntario.
 *
 * **Por qué existe.** Su hermana de arriba pide `status: "INVITADA"`, así que en cuanto el
 * voluntario contestaba «sí», su propio evento desaparecía del portal. Quedaba en el correo y
 * en ningún otro lado: ni dónde era, ni a qué hora, ni qué llevar. Esta consulta es la que lo
 * trae de vuelta.
 *
 * **El corte de horas pasa por `horaLocalDeAhora` y no puede no pasar.** `endsAt` guarda hora
 * de reloj argentina sin zona (lo explica `./hora-local.ts`) y `input.now` es un instante real.
 * Compararlos crudos corre el corte tres horas: un evento que termina a las 23 se caería de la
 * lista a las 20.
 *
 * Aviso para quien pase por acá: las pestañas de la bandeja del gestor
 * (`./inbox-filters.ts`) **todavía tienen ese desfase**, comparan `startsAt` contra un `now`
 * crudo. Arreglarlas es otra tanda y toca sus propias pruebas; no se arregla a medias desde
 * esta consulta.
 */
export async function listMyUpcomingAssignments(input: {
  workspaceId: string;
  memberId: string;
  now: Date;
}) {
  return prisma.coverageAssignment.findMany({
    where: {
      memberId: input.memberId,
      status: { in: ["ACEPTADA", "CONFIRMADA"] },
      coverage: {
        workspaceId: input.workspaceId,
        endsAt: { gte: horaLocalDeAhora(input.now) },
      },
    },
    select: {
      id: true,
      status: true,
      // El rol trae su propio horario: un fotógrafo de la ceremonia puede entrar dos horas
      // antes que el de la fiesta, y lo que se agenda es el horario del rol, no el del evento.
      role: {
        select: {
          name: true,
          startsAt: true,
          endsAt: true,
          equipmentRequired: true,
        },
      },
      coverage: {
        select: {
          title: true,
          startsAt: true,
          endsAt: true,
          addressLine: true,
          city: true,
        },
      },
    },
    orderBy: { coverage: { startsAt: "asc" } },
  });
}

/**
 * El nombre con el que la institución se presenta: el comercial si lo cargó, si no el del
 * workspace.
 *
 * **Por qué hace falta.** El portal resuelve su contexto con `loadPortalContext`, que trae
 * `{ id, name }` del workspace y nada más. Para un título de calendario eso no alcanza: el
 * evento se guarda en el teléfono del voluntario junto a los de su vida, y «Asociación Civil
 * …» no es como la conoce. El resto del módulo —la pantalla de la invitación, los correos— ya
 * usa `nombreDeLaInstitucion`, así que acá se usa la misma.
 */
export async function loadInstitutionName(input: {
  workspaceId: string;
  workspaceName: string;
}): Promise<string> {
  const branding = await prisma.fotofficeWorkspaceBranding.findUnique({
    where: { workspaceId: input.workspaceId },
    select: { commercialName: true },
  });
  return nombreDeLaInstitucion({
    commercialName: branding?.commercialName,
    workspaceName: input.workspaceName,
  });
}

/**
 * De qué institución es esta convocatoria: lo primero que hay que saber del enlace del correo.
 *
 * **Por qué existe.** La pantalla del enlace resolvía la institución desde la PERSONA —la cookie
 * del último perfil, si no su ficha ACTIVE más antigua— y después buscaba la convocatoria ahí
 * adentro. Con eso, el `callId` del enlace no decidía nada: quien no tenía ninguna ficha activa
 * caía en el portal genérico, y quien la tenía en otra institución caía en el portal de esa otra.
 * Esta consulta invierte el orden: la institución sale del enlace.
 *
 * **Lo que devuelve es todo lo que esa pantalla puede llegar a mostrar sin autorizar a nadie**: el
 * nombre de la institución (el que la persona ya leyó en el correo) y el estado de la
 * convocatoria. Ni el título, ni la fecha, ni la dirección, ni los roles: eso lo trae
 * `loadCallForPortal` recién cuando la autorización salió bien.
 */
export async function loadCallInstitutionForLink(input: { callId: string }) {
  // aislamiento: es LA consulta que resuelve de qué workspace estamos hablando, así que no puede
  // filtrar por uno — lo devuelve. Quien la llama (`acceso-por-enlace-server.ts`) usa ese
  // workspace para todo lo demás, y nada de la cobertura sale de acá.
  return prisma.coverageCall.findUnique({
    where: { id: input.callId },
    select: {
      id: true,
      status: true,
      workspaceId: true,
      workspace: {
        select: {
          id: true,
          name: true,
          fotofficeBranding: { select: { commercialName: true } },
        },
      },
    },
  });
}

/**
 * De qué institución es esta invitación, y de quién es.
 *
 * El mismo problema que `loadCallInstitutionForLink` y la misma inversión, con un cuidado más: una
 * invitación es de una persona. El filtro `member: { userId }` —el `userId` de la sesión, nunca
 * uno del navegador— va en el mismo `where`, así que la invitación de otra persona **no aparece**
 * y la pantalla cae en el mismo `notFound()` que un id que no existe. Nadie se entera de que
 * existe la invitación de otro, igual que antes.
 *
 * Trae el estado de la ficha —no sólo su id— porque de eso depende el motivo que se muestra: a
 * quien tiene la ficha dada de baja hay que decírselo, no dejarlo en una pantalla genérica.
 */
export async function loadAssignmentInstitutionForLink(input: {
  assignmentId: string;
  userId: number;
}) {
  // aislamiento: resuelve DE QUÉ workspace es el enlace, así que no puede filtrar por uno. En su
  // lugar filtra por `member: { userId }`, que es MÁS angosto que un workspace: sólo las
  // invitaciones de esta persona, en cualquier institución.
  return prisma.coverageAssignment.findFirst({
    where: { id: input.assignmentId, member: { userId: input.userId } },
    select: {
      id: true,
      member: {
        select: { id: true, firstName: true, lastName: true, status: true },
      },
      coverage: {
        select: {
          workspaceId: true,
          workspace: {
            select: {
              id: true,
              name: true,
              fotofficeBranding: { select: { commercialName: true } },
            },
          },
        },
      },
    },
  });
}

/**
 * La ficha de socio de esta persona en ESTA institución, en cualquier estado.
 *
 * `loadPortalContext` sólo devuelve fichas `ACTIVE`, y por eso no sirve para esto: para decirle a
 * alguien "tu ficha en Foto Positiva no está activa" hay que poder encontrar la ficha inactiva.
 * El estado lo juzga `puedeAbrirLaConvocatoria` (ver `acceso-por-enlace.ts`), no esta consulta.
 *
 * La más antigua si hubiera más de una: `Member` tiene `@@unique([workspaceId, userId])`, así que
 * no puede haber dos, pero el orden deja el resultado determinista de todas formas.
 */
export async function loadMemberForLink(input: {
  workspaceId: string;
  userId: number;
}) {
  return prisma.member.findFirst({
    where: { workspaceId: input.workspaceId, userId: input.userId },
    select: { id: true, firstName: true, lastName: true, status: true },
    orderBy: { createdAt: "asc" },
  });
}

/**
 * El detalle de una convocatoria para el portal del voluntario.
 *
 * Trae la cobertura completa —**dirección incluida**, ver §3.4 del diseño: quien la ve es un
 * colaborador con sesión iniciada y sin la dirección no puede decidir si le queda cerca— y sus
 * roles con TODAS sus asignaciones y postulaciones (de cualquier persona, no solo de quien
 * mira), para que la pantalla calcule cupos con `cupos.ts` y elegibilidad con `elegibilidad.ts`
 * sin una segunda consulta. Que ese detalle llegue hasta acá no filtra nada hacia el navegador:
 * la pantalla lo reduce a números y booleanos antes de pintar nada.
 *
 * Devuelve `null` si la convocatoria es de otro workspace. **No** trae `privateBriefing`: eso es
 * solo para quien ya está asignado (tanda siguiente), y esta consulta la usa cualquier
 * colaborador que abra el enlace.
 *
 * Trae `visibility` y `visibilityValues` sin decidir nada con ellos: la decisión es de
 * `puedePostularse` en `elegibilidad.ts`, junto con el resto de las razones por las que alguien
 * puede o no anotarse. Acá no se filtra la fila —se devuelve igual— porque el enlace directo
 * existe y quien lo abra merece leer por qué no le corresponde, en vez de un «no existe».
 */
export async function loadCallForPortal(input: {
  workspaceId: string;
  callId: string;
}) {
  return prisma.coverageCall.findFirst({
    where: { id: input.callId, workspaceId: input.workspaceId },
    select: {
      id: true,
      title: true,
      visibility: true,
      visibilityValues: true,
      publicSummary: true,
      status: true,
      urgency: true,
      applicationsCloseAt: true,
      coverage: {
        select: {
          title: true,
          startsAt: true,
          endsAt: true,
          addressLine: true,
          city: true,
          // La dirección de una convocatoria se muestra siempre (ver el comentario de
          // `CoverageCall.privateBriefing` en el esquema), así que el punto que la acompaña
          // también: es lo que decide si alguien se puede anotar o le queda lejos.
          latitude: true,
          longitude: true,
          instructions: true,
          roles: {
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              name: true,
              // Los tres requisitos, no uno. El correo los manda los tres y esta pantalla es a
              // la que se llega desde ese correo: traer sólo `requirements` hacía que el
              // voluntario viera menos de lo que le habían prometido.
              requirements: true,
              equipmentRequired: true,
              minExperience: true,
              // El horario propio del rol, para los que no van todo el evento.
              startsAt: true,
              endsAt: true,
              vacancies: true,
              assignments: { select: { status: true, memberId: true } },
              applications: { select: { memberId: true } },
            },
          },
        },
      },
    },
  });
}

/**
 * Las entregas de galería de una cobertura. Primer lector de `CoverageDeliverable` en todo el
 * código: las 44 filas que ya existen nunca se habían mostrado en ninguna pantalla.
 *
 * El aislamiento va en el `where`, por la cobertura: una entrega de otra institución no aparece
 * ni poniendo el id a mano en la dirección.
 */
export async function listGalleryDeliverables(input: {
  workspaceId: string;
  coverageId: string;
}) {
  return prisma.coverageDeliverable.findMany({
    where: {
      kind: "GALERIA",
      coverage: { id: input.coverageId, workspaceId: input.workspaceId },
    },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      status: true,
      url: true,
      notes: true,
      dueAt: true,
      deliveredAt: true,
      responsibleMemberId: true,
      externalProvider: true,
      externalAlbumUri: true,
      externalAlbumKey: true,
      downloadSize: true,
      responsible: { select: { firstName: true, lastName: true } },
    },
  });
}

/** Lo que el listado del portal necesita de cada entrega de galería. */
const SELECT_GALERIA_PORTAL = {
  id: true,
  status: true,
  externalAlbumUri: true,
  externalAlbumKey: true,
  coverage: { select: { id: true, title: true, startsAt: true, city: true } },
} as const;

/**
 * Las galerías del RESTO del equipo, las del evento más nuevo primero y paginadas.
 *
 * **Excluye las coberturas que esta persona cubrió**, que vienen enteras por
 * `listMyGalleryDeliverablesForPortal`. Si no se excluyeran, una cobertura suya aparecería dos
 * veces en la misma pantalla.
 *
 * **La página se acota acá, no en la pantalla.** El número viene de la dirección: sin acotar,
 * `?p=99999` daba una lista vacía con el cartel «no hay ninguna galería» —que es mentira— y, con
 * un número de veinte dígitos, un `skip` que no cabe en un entero y una pantalla de error.
 *
 * Trae las de TODAS las coberturas de la institución, en cualquier estado: lo decidió Daniel el
 * 09/12. El aislamiento va en el `where`, por la cobertura.
 */
export async function listGalleryDeliverablesForPortal(input: {
  workspaceId: string;
  /** Las coberturas que cubrió, para no repetirlas: van en su propio grupo. */
  excluirCoberturas: readonly string[];
  pagina: number;
  porPagina: number;
}) {
  // El `where` va escrito en cada llamada, no en una variable compartida: así el filtro por
  // institución se lee desde la consulta misma, que es lo que revisa el guardia de aislamiento.
  const total = await prisma.coverageDeliverable.count({
    where: {
      kind: "GALERIA",
      coverage: {
        workspaceId: input.workspaceId,
        id: { notIn: [...input.excluirCoberturas] },
      },
    },
  });

  const paginas = Math.max(1, Math.ceil(total / input.porPagina));
  const pagina = Math.min(Math.max(1, input.pagina), paginas);

  const filas = await prisma.coverageDeliverable.findMany({
    where: {
      kind: "GALERIA",
      coverage: {
        workspaceId: input.workspaceId,
        id: { notIn: [...input.excluirCoberturas] },
      },
    },
    orderBy: [{ coverage: { startsAt: "desc" } }, { createdAt: "asc" }],
    skip: (pagina - 1) * input.porPagina,
    take: input.porPagina,
    select: SELECT_GALERIA_PORTAL,
  });

  return { total, filas, pagina, paginas };
}

/**
 * Las galerías de las coberturas que esta persona cubrió. **Sin paginar**, con un tope por si
 * acaso.
 *
 * Van enteras y en su propio grupo porque son lo que viene a buscar: el listado del resto está
 * ordenado por fecha del evento, así que un evento suyo de 2016 quedaba veinticinco páginas
 * adentro, y la pantalla le decía que no había cubierto nada.
 */
export async function listMyGalleryDeliverablesForPortal(input: {
  workspaceId: string;
  coverageIds: readonly string[];
  tope: number;
}) {
  if (input.coverageIds.length === 0) return [];
  return prisma.coverageDeliverable.findMany({
    where: {
      kind: "GALERIA",
      coverage: {
        workspaceId: input.workspaceId,
        id: { in: [...input.coverageIds] },
      },
    },
    orderBy: [{ coverage: { startsAt: "desc" } }, { createdAt: "asc" }],
    take: input.tope,
    select: SELECT_GALERIA_PORTAL,
  });
}

/**
 * Los ids de las coberturas que esta persona cubrió: su asignación está en
 * `ASSIGNMENT_COVERED_STATUSES`.
 *
 * Devuelve ids y nada más. Sirve para dos cosas: separar «las tuyas» en el listado, y decidir si
 * para ESTA cobertura es `VOLUNTARIO_ASIGNADO` o `VOLUNTARIO`.
 */
export async function listMyCoveredCoverageIds(input: {
  workspaceId: string;
  memberId: string;
}): Promise<string[]> {
  const filas = await prisma.coverageAssignment.findMany({
    where: {
      memberId: input.memberId,
      status: { in: [...ASSIGNMENT_COVERED_STATUSES] },
      coverage: { workspaceId: input.workspaceId },
    },
    select: { coverageId: true },
  });
  return [...new Set(filas.map((f) => f.coverageId))];
}

/**
 * Una entrega de galería para el visor del portal, con su cobertura y si esta persona la cubrió.
 *
 * Una sola consulta: el `deliverableId` viene de la dirección, así que el filtro por institución
 * es lo que hace que pegar el id de otra institución no muestre nada. La asignación se pide
 * anidada y acotada a esta persona —no sale ninguna asignación de nadie más— para no hacer una
 * segunda vuelta a la base sólo para saber si el álbum es suyo.
 */
export async function loadGalleryDeliverableForPortal(input: {
  workspaceId: string;
  memberId: string;
  deliverableId: string;
}) {
  return prisma.coverageDeliverable.findFirst({
    where: {
      id: input.deliverableId,
      kind: "GALERIA",
      coverage: { workspaceId: input.workspaceId },
    },
    select: {
      id: true,
      status: true,
      url: true,
      externalAlbumUri: true,
      externalAlbumKey: true,
      downloadSize: true,
      coverage: {
        select: {
          id: true,
          title: true,
          startsAt: true,
          city: true,
          roles: {
            select: {
              assignments: {
                where: {
                  memberId: input.memberId,
                  status: { in: [...ASSIGNMENT_COVERED_STATUSES] },
                },
                select: { id: true },
                take: 1,
              },
            },
          },
        },
      },
    },
  });
}

/**
 * Las coberturas que van al calendario de Google de la institución, con todo lo que el evento
 * necesita decir: los roles, quién va en cada uno y en qué anda.
 *
 * **Ventana, no historia entera.** Sólo las que terminan después de `desde` (el cron manda 90
 * días atrás). Las 51 coberturas de 2015-2017 importadas desde la planilla de Foto Positiva no
 * tienen por qué viajar a Google, y además cada una sería una escritura por pasada.
 *
 * El nombre de quien gestiona sale de `WorkspaceMembership` y no de `User`, igual que en
 * `loadCoordinatorName`: así la consulta lleva `workspaceId` y alguien que ya no pertenece a la
 * institución no aparece nombrado en un calendario.
 */
export async function loadCoberturasParaCalendario(input: {
  workspaceId: string;
  desde: Date;
  tope: number;
}) {
  const coberturas = await prisma.coverage.findMany({
    where: { workspaceId: input.workspaceId, endsAt: { gte: input.desde } },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    take: input.tope,
    select: {
      id: true,
      title: true,
      status: true,
      startsAt: true,
      endsAt: true,
      addressLine: true,
      city: true,
      coordinatorUserId: true,
      // El nombre de la organización solicitante NO está en la solicitud: la solicitud guarda
      // `clientId` y el nombre que se escribió en el formulario público queda en
      // `Client.businessName` (ver `submit.ts`). Pedirlo como `request.orgName` compila en
      // local con un cliente de Prisma viejo y falla en el CI.
      request: { select: { client: { select: { businessName: true } } } },
      roles: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          name: true,
          vacancies: true,
          startsAt: true,
          endsAt: true,
          assignments: {
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: {
              status: true,
              member: { select: { firstName: true, lastName: true } },
            },
          },
        },
      },
    },
  });

  const userIds = [
    ...new Set(coberturas.map((c) => c.coordinatorUserId).filter((v): v is number => v !== null)),
  ];
  const membresias = userIds.length
    ? await prisma.workspaceMembership.findMany({
        where: { workspaceId: input.workspaceId, userId: { in: userIds } },
        select: { userId: true, user: { select: { name: true, email: true } } },
      })
    : [];

  return {
    coberturas,
    gestores: new Map(membresias.map((m) => [m.userId, m.user])),
  };
}

/** Las instituciones con el calendario de coberturas encendido, las más atrasadas primero. */
export async function loadWorkspacesConCalendario(tope: number): Promise<string[]> {
  // aislamiento: es la consulta del cron, que atiende a TODAS las instituciones que encendieron
  // el interruptor. No tiene una sola a la que filtrar; devuelve ids y nada más, y cada
  // institución se sincroniza después por separado, con su `workspaceId` en cada consulta.
  const filas = await prisma.coverageSettings.findMany({
    where: { googleCalendarEnabled: true },
    orderBy: [{ googleCalendarSyncAt: { sort: "asc", nulls: "first" } }],
    take: tope,
    select: { workspaceId: true },
  });
  return filas.map((f) => f.workspaceId);
}

/** Guarda el calendario que se acaba de crear. No pisa uno que ya estaba. */
export async function guardarCalendarioDeCoberturas(input: {
  workspaceId: string;
  calendarId: string;
}): Promise<void> {
  await prisma.coverageSettings.updateMany({
    where: { workspaceId: input.workspaceId, googleCalendarId: null },
    data: { googleCalendarId: input.calendarId },
  });
}

/** Deja anotado cómo terminó la última pasada. `error` en null borra el aviso anterior. */
export async function anotarPasadaDeCalendario(input: {
  workspaceId: string;
  cuando: Date;
  error: string | null;
}): Promise<void> {
  await prisma.coverageSettings.updateMany({
    where: { workspaceId: input.workspaceId },
    data: { googleCalendarSyncAt: input.cuando, googleCalendarSyncError: input.error },
  });
}
