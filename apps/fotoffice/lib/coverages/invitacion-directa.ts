import "server-only";
import { Prisma, prisma } from "@repo/db";
import { appUrl } from "@/lib/app-url";
import { COVERAGE_EMAIL_KEYS } from "@/lib/communications/constants";
import { loadWorkspaceEmailContext } from "@/lib/communications/load-workspace-signature";
import { sendAndLogEmail } from "@/lib/communications/send-and-log";
import { participaDeCoberturas } from "./colaboradores";
import { buildAssignmentInvitedEmail } from "./emails";
import { ConflictoDeEquipo, planInvitacionDirecta } from "./equipo";
import { aplicarEfectosSobreLaBusqueda } from "./equipo-server";
import { recordEvent } from "./events";
import { fechaArgentina, fechaHoraArgentina } from "./format";
import { ASSIGNMENT_LIVE_STATUSES } from "./states";

/**
 * Lo que hace falta para escribirle a quien acaba de quedar invitada.
 *
 * Se arma DENTRO de la transacción —es ahí donde nace la asignación y donde ya se leyó todo lo
 * demás— y se usa DESPUÉS, cuando la transacción cerró. Nunca al revés: un correo mandado
 * adentro de una transacción que después se revierte le avisa a una persona de una invitación
 * que no existe.
 */
export type DatosDeInvitacion = {
  assignmentId: string;
  /** `null` cuando esa persona no tiene correo cargado en el padrón. */
  destinatario: string | null;
  greetingName: string | null;
  coverageTitle: string;
  roleName: string;
  startsAt: Date;
  city: string | null;
  respondBy: Date | null;
};

/**
 * El correo a quien quedó invitada, sea porque se la seleccionó de las postulaciones o porque
 * se la invitó directo. Es el mismo aviso: lo que sigue es su respuesta.
 *
 * Devuelve el aviso para la coordinación si no salió, o `null` si salió o si no había a dónde
 * mandarlo. Que falle no vuelve atrás nada: la persona ya está invitada y la puede ver en su
 * portal; `sendAndLogEmail` no lanza y deja registrado el intento.
 */
export async function avisarInvitacion(
  workspaceId: string,
  datos: DatosDeInvitacion | null,
): Promise<string | null> {
  if (!datos) return null;
  if (!datos.destinatario) {
    // No es un fallo del envío: esa persona no tiene correo en el padrón. La coordinación
    // necesita saberlo para avisarle por otro lado, o no la va a esperar nunca.
    return "La invitación quedó hecha, pero esa persona no tiene correo cargado: avisale vos.";
  }

  const contexto = await loadWorkspaceEmailContext(workspaceId);
  const base = appUrl();

  const r = await sendAndLogEmail({
    workspaceId: workspaceId,
    to: datos.destinatario,
    templateKey: COVERAGE_EMAIL_KEYS.ASSIGNMENT_INVITED,
    body: buildAssignmentInvitedEmail({
      context: contexto,
      greetingName: datos.greetingName,
      coverageTitle: datos.coverageTitle,
      roleName: datos.roleName,
      fechaLabel: fechaHoraArgentina(datos.startsAt),
      city: datos.city,
      // Directo a la pantalla donde contesta: abre el correo en el teléfono y tiene que poder
      // responder en dos toques.
      assignmentUrl: base ? `${base}/portal/coberturas/asignacion/${datos.assignmentId}` : "",
      // `respondBy` es un plazo que pone la coordinación, de la misma familia que el cierre de
      // postulaciones: hora de reloj argentina, no un instante del sistema. Hoy todavía no hay
      // pantalla que lo cargue (las 102 asignaciones de producción lo tienen vacío); cuando la
      // haya, tiene que leerse con `leerHoraLocal`. Ver `lib/coverages/hora-local.ts`.
      respondByLabel: datos.respondBy ? fechaArgentina(datos.respondBy) : null,
    }),
  });

  return r.status === "SENT"
    ? null
    : "La invitación quedó hecha, pero el correo no salió. Está registrado: avisale por otro lado.";
}

/**
 * **NO BORRAR: es lo que impide que dos coordinadores llenen la misma vacante.**
 *
 * Parece una consulta inútil —lee una fila y tira el resultado— y no lo es: `FOR UPDATE` toma el
 * candado de esa fila hasta que la transacción confirma. Mientras tanto, cualquier otra
 * transacción que intente tomarlo sobre el MISMO rol espera.
 *
 * Sin esto, el caso es este: un rol de una vacante, dos personas anotadas, dos coordinadores que
 * aprietan «Sumar al equipo» sobre postulantes DISTINTOS en el mismo instante. Postgres corre las
 * transacciones de Prisma en `READ COMMITTED`: las dos cuentan cero asignaciones vivas antes de
 * que ninguna escriba, las dos pasan el control de cupo y las dos escriben. El índice único
 * `(coverageId, memberId)` no frena nada, porque son dos personas diferentes. Resultado: dos
 * voluntarios invitados a un solo lugar, los dos confirman, y a la organización solicitante se le
 * avisa que el equipo está completo.
 *
 * Con el candado, la segunda transacción espera a que la primera confirme y recién ahí cuenta —
 * ya con la asignación nueva a la vista—, así que ve el rol lleno y sale por `ROL_YA_LLENO`, que
 * es justo lo que esa frase quiere decir.
 *
 * Va SIEMPRE antes del recuento y dentro de la misma transacción que escribe. Tomarlo después de
 * contar no sirve de nada, y tomarlo en una transacción distinta de la que escribe tampoco: el
 * candado se suelta al confirmar.
 *
 * No necesita migración ni índice nuevo: `CoverageRole.id` es la clave primaria.
 */
export async function bloquearRol(tx: Prisma.TransactionClient, roleId: string): Promise<void> {
  // aislamiento: no lee ningún dato, sólo toma el candado; quien lo usa filtra por workspace.
  await tx.$executeRaw`SELECT id FROM "CoverageRole" WHERE id = ${roleId} FOR UPDATE`;
}

/**
 * Cuántas asignaciones vivas tiene este rol, contadas contra la base en este instante.
 *
 * **Una vacante no se puede asignar dos veces.** Dos coordinadores con la misma pantalla
 * abierta es un caso real, y lo que uno ve pintado en su navegador puede tener minutos de
 * viejo. Por eso el cupo se cuenta ADENTRO de la transacción y no se confía en lo que trajo la
 * pantalla.
 *
 * El recuento solo dice la verdad si nadie más puede estar contando lo mismo al mismo tiempo, y
 * de eso se ocupa `bloquearRol`, que las dos acciones llaman antes. Detrás quedan las otras dos
 * barreras, cada una para lo suyo: `@@unique([coverageId, memberId])` impide que la misma
 * persona entre dos veces a la misma cobertura, y `planSeleccionarPostulacion` /
 * `planInvitacionDirecta` deciden, con este número, si todavía queda lugar.
 */
export async function contarAsignadasVivas(
  tx: Prisma.TransactionClient,
  input: { workspaceId: string; roleId: string },
): Promise<number> {
  return tx.coverageAssignment.count({
    where: {
      roleId: input.roleId,
      status: { in: [...ASSIGNMENT_LIVE_STATUSES] },
      coverage: { workspaceId: input.workspaceId },
    },
  });
}

/**
 * Qué decirle a la coordinación cuando la transacción de armar equipo se cayó por algo que no es
 * un conflicto previsto.
 *
 * **Solo el choque del índice único significa "ya está en el equipo".** Antes los dos `catch`
 * eran ciegos: cualquier fallo —la base caída un segundo, un timeout— le decía a la coordinación
 * «Esa persona ya está en el equipo de esta cobertura», que es información falsa sobre el estado
 * del equipo y la lleva a no reintentar y a buscar a otro. Un mensaje amable que afirma algo
 * falso es peor que un error.
 *
 * P2002 es `@@unique([coverageId, memberId])`: esa persona entró al equipo desde otra pantalla
 * entre el recuento y la escritura. Es la carrera que el recuento no llega a cubrir —el candado
 * del rol serializa el cupo, no a la misma persona entrando por dos roles distintos— y se traduce
 * al aviso legible. Lo demás se registra y se pide reintentar.
 */
export function errorAlArmarElEquipo(
  error: unknown,
  contexto: Record<string, string>,
): { ok: false; error: string } {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return { ok: false, error: "Esa persona ya está en el equipo de esta cobertura." };
  }
  console.error("[fotoffice][coberturas] no se pudo armar el equipo", {
    ...contexto,
    detalle: error instanceof Error ? error.message : "error desconocido",
  });
  return { ok: false, error: "No pudimos guardarlo. Probá de nuevo." };
}

/** Si esta persona ya tiene una asignación viva en esta cobertura, en cualquiera de sus roles. */
export async function yaEstaEnElEquipo(
  tx: Prisma.TransactionClient,
  input: { workspaceId: string; coverageId: string; memberId: string },
): Promise<boolean> {
  const fila = await tx.coverageAssignment.findFirst({
    where: {
      coverageId: input.coverageId,
      memberId: input.memberId,
      status: { in: [...ASSIGNMENT_LIVE_STATUSES] },
      coverage: { workspaceId: input.workspaceId },
    },
    select: { id: true },
  });
  return fila !== null;
}

/**
 * Invitar directo a un colaborador activo que no se postuló.
 *
 * Mismo apretón de manos que al seleccionar una postulación —la asignación nace en `INVITADA` y
 * la persona todavía tiene que contestar—, con `origin: "INVITACION_DIRECTA"` para que el
 * historial distinga a quien se ofreció de a quien salimos a buscar.
 *
 * Lo usan la pantalla y el conector: quien llama ya comprobó que la persona puede coordinar.
 */
export async function invitarDirecto(
  actor: { workspaceId: string; userId: number; actorLabel: string },
  input: { roleId: string; memberId: string; criteria: string | null },
): Promise<{ ok: true; coverageId: string; warn: string | null } | { ok: false; error: string }> {
  const { workspaceId, userId, actorLabel } = actor;
  const { roleId, memberId, criteria } = input;

  let coverageIdParaRevalidar = "";
  let invitacion: DatosDeInvitacion | null = null;

  try {
    await prisma.$transaction(async (tx) => {
      // Primera sentencia de la transacción: acá el rol llega derecho del formulario, así que el
      // candado se puede tomar antes que nada. Ver `bloquearRol` — es lo que impide que dos
      // coordinadores llenen la misma vacante al mismo tiempo. No es un chequeo de permisos: un
      // `roleId` ajeno bloquea una fila que después no aparece en la consulta de abajo.
      await bloquearRol(tx, roleId);

      // El rol tiene que ser de una cobertura de ESTE workspace, y el filtro va en la consulta
      // y no en un chequeo posterior: un `roleId` ajeno llegado a mano en el `FormData`
      // simplemente no aparece.
      const rol = await tx.coverageRole.findFirst({
        where: { id: roleId, coverage: { workspaceId } },
        select: {
          id: true,
          name: true,
          vacancies: true,
          coverageId: true,
          coverage: { select: { status: true, title: true, startsAt: true, city: true } },
        },
      });
      if (!rol) throw new ConflictoDeEquipo("No encontramos ese rol.");
      coverageIdParaRevalidar = rol.coverageId;

      // El socio también tiene que ser de este workspace y tener perfil de colaborador activo.
      // Un `memberId` de otra institución vuelve `null` acá y cae en el mismo mensaje que
      // alguien sin perfil: la pantalla ofrece solo los colaboradores activos del propio
      // padrón, pero eso es cortesía, no el control.
      const socio = await tx.member.findFirst({
        where: { id: memberId, workspaceId },
        // El correo y el nombre son para el aviso; el perfil, para el control de más abajo.
        select: {
          id: true,
          email: true,
          firstName: true,
          status: true,
          coverageProfile: { select: { active: true } },
        },
      });

      const asignadasVivas = await contarAsignadasVivas(tx, {
        workspaceId,
        roleId: rol.id,
      });
      const yaEstaAsignado = socio
        ? await yaEstaEnElEquipo(tx, {
            workspaceId,
            coverageId: rol.coverageId,
            memberId: socio.id,
          })
        : false;

      const plan = planInvitacionDirecta({
        coverageStatus: rol.coverage.status,
        tienePerfilActivo: participaDeCoberturas({
          estadoEnElPadron: socio?.status,
          perfil: socio?.coverageProfile,
        }),
        yaEstaAsignado,
        rol: { vacancies: rol.vacancies, asignadasVivas, asignadasAceptadas: 0 },
      });
      if (!plan.ok) throw new ConflictoDeEquipo(plan.error);

      // aislamiento: `CoverageAssignment` no tiene columna de workspace; la cuelga `coverageId`,
      // que sale del rol ya verificado contra este workspace.
      const asignacion = await tx.coverageAssignment.create({
        data: {
          coverageId: rol.coverageId,
          roleId: rol.id,
          memberId,
          origin: "INVITACION_DIRECTA",
          assignedByUserId: userId,
          criteria,
          status: "INVITADA",
        },
      });
      await recordEvent(tx, {
        workspaceId,
        entityType: "ASSIGNMENT",
        entityId: asignacion.id,
        type: "CREADA",
        toStatus: "INVITADA",
        actorUserId: userId,
        actorLabel,
        note: criteria,
      });

      invitacion = {
        assignmentId: asignacion.id,
        destinatario: socio?.email ?? null,
        greetingName: socio?.firstName ?? null,
        coverageTitle: rol.coverage.title,
        roleName: rol.name,
        startsAt: rol.coverage.startsAt,
        city: rol.coverage.city,
        respondBy: asignacion.respondBy,
      };

      await aplicarEfectosSobreLaBusqueda(tx, {
        workspaceId,
        coverageId: rol.coverageId,
        actorUserId: userId,
        actorLabel,
      });
    });
  } catch (error) {
    if (error instanceof ConflictoDeEquipo) return { ok: false, error: error.message };
    return errorAlArmarElEquipo(error, { accion: "invitar directo", roleId, memberId });
  }

  const warn = await avisarInvitacion(workspaceId, invitacion);

  return { ok: true, coverageId: coverageIdParaRevalidar, warn };
}
