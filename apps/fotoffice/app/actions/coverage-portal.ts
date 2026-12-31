"use server";

import { revalidatePath } from "next/cache";
import { prisma, Prisma } from "@repo/db";
import { appUrl } from "@/lib/app-url";
import { requireAuth } from "@/lib/auth";
import { COVERAGE_EMAIL_KEYS } from "@/lib/communications/constants";
import { loadWorkspaceEmailContext } from "@/lib/communications/load-workspace-signature";
import { sendAndLogEmail } from "@/lib/communications/send-and-log";
import {
  resolverEnlaceDeConvocatoria,
  resolverEnlaceDeInvitacion,
} from "@/lib/coverages/acceso-por-enlace-server";
import {
  loadCollaboratorProfile,
  loadCoverageCoordinatorEmail,
  loadSettings,
  loadWorkspaceContactEmail,
} from "@/lib/coverages/repository";
import { leAlcanzaLaConvocatoria } from "@/lib/coverages/alcance";
import {
  asegurarAlbumDeLaCobertura,
  quizasBorrarElAlbum,
} from "@/lib/coverages/album-del-evento-server";
import {
  estadoDeLaBaja,
  horasHastaElEvento,
  textosDeLaBaja,
} from "@/lib/coverages/baja-voluntario";
import { perfilHabilitado } from "@/lib/coverages/colaboradores";
import {
  buildAssignmentConfirmedEmail,
  buildAssignmentWithdrawnEmail,
  buildTeamCompleteEmail,
  destinatariosDeCoordinacion,
} from "@/lib/coverages/emails";
import { fechaHoraArgentina } from "@/lib/coverages/format";
import { puedePostularse, type CandidatoAConvocatoria } from "@/lib/coverages/elegibilidad";
import {
  ConflictoDeEquipo,
  YA_RESPONDIDA,
  planResponderInvitacion,
} from "@/lib/coverages/equipo";
import {
  aplicarEfectosSobreLaBusqueda,
  prepararAvisoDeEquipoCompleto,
  type AvisoDeEquipoCompleto,
} from "@/lib/coverages/equipo-server";
import { ASSIGNMENT_LIVE_STATUSES } from "@/lib/coverages/states";
import {
  assertApplicationTransition,
  assertAssignmentTransition,
} from "@/lib/coverages/transitions";
import { recordEvent } from "@/lib/coverages/events";

/**
 * Lo máximo que se guarda de lo que escribe quien avisa que no puede ir.
 *
 * El campo es opcional y se completa desde el teléfono: no hace falta más, y el texto termina
 * en la nota del historial y dentro de un correo.
 */
const MOTIVO_MAX = 500;

/**
 * Cuando la baja llega tarde porque algo ya la resolvió.
 *
 * Pasa de verdad: la coordinación canceló la asignación mientras la persona tenía la pantalla
 * abierta, o tocó el botón dos veces. No es un error de nadie, así que no se lo cuenta como uno.
 */
const BAJA_YA_RESUELTA = "Esto ya estaba resuelto: no hace falta que hagas nada más.";

export type PostularseState = { error: string | null; ok: string | null };

/**
 * Un voluntario se postula a un rol de una convocatoria.
 *
 * Es voluntariado, no un trámite: los mensajes son los amables que ya define
 * `lib/coverages/elegibilidad.ts`, no un genérico "no cumplís los requisitos".
 *
 * **Todo se vuelve a mirar acá con los datos de este instante.** La pantalla esconde el botón
 * por cortesía cuando ya no corresponde postularse, pero eso no es el control — dos pestañas
 * abiertas es un caso real (ver el plan), y `puedePostularse` es la única fuente de verdad sobre
 * quién puede anotarse. Esta función solo arma, fresco, lo que esa función pura necesita.
 *
 * **La institución sale del `callId`, igual que en la pantalla.** Mientras acá se resolvía desde
 * la persona, quien es socio de dos instituciones podía ver la convocatoria y recibir "No
 * encontramos esa convocatoria." al apretar el botón, porque la acción la buscaba en la otra
 * institución. Son el mismo arreglo: ver `lib/coverages/acceso-por-enlace-server.ts`.
 */
export async function postularseAction(
  _prev: PostularseState | undefined,
  formData: FormData,
): Promise<PostularseState> {
  const user = await requireAuth();

  const callId = formData.get("callId")?.toString() ?? "";
  const roleId = formData.get("roleId")?.toString() ?? "";
  const message = formData.get("message")?.toString().trim() || null;

  const enlace = await resolverEnlaceDeConvocatoria({ userId: user.id, callId });
  if (enlace.estado === "NO_EXISTE") {
    return { error: "No encontramos esa convocatoria.", ok: null };
  }
  // El mismo motivo que muestra la pantalla, por si el estado cambió entre que se pintó y que se
  // apretó el botón: "la coordinación te dio de baja mientras mirabas" merece esa frase y no un
  // "no está disponible" genérico.
  if (enlace.estado === "SIN_ACCESO") {
    return { error: enlace.motivo.detalle, ok: null };
  }
  const context = { workspace: { id: enlace.workspaceId }, member: enlace.member };

  // El rol tiene que pertenecer a una convocatoria de ESTE workspace y con ESTE id: el filtro va
  // en la misma consulta, no en un chequeo aparte después de traerla — un roleId ajeno o de otra
  // convocatoria simplemente no aparece.
  const rol = await prisma.coverageRole.findFirst({
    where: {
      id: roleId,
      coverage: { call: { id: callId, workspaceId: context.workspace.id } },
    },
    select: {
      id: true,
      coverageId: true,
      coverage: {
        select: {
          call: {
            select: {
              id: true,
              status: true,
              applicationsCloseAt: true,
              visibility: true,
              visibilityValues: true,
            },
          },
        },
      },
    },
  });
  if (!rol || !rol.coverage.call) {
    return { error: "No encontramos esa convocatoria.", ok: null };
  }
  const call = rol.coverage.call;

  const [perfil, postulacionExistente, asignacionViva] = await Promise.all([
    loadCollaboratorProfile({ workspaceId: context.workspace.id, memberId: context.member.id }),
    // aislamiento: por `rol.id`, que se leyó filtrando por la convocatoria de este workspace,
    // y por el `memberId` de la sesión.
    prisma.coverageApplication.findUnique({
      where: { roleId_memberId: { roleId: rol.id, memberId: context.member.id } },
      select: { id: true },
    }),
    // aislamiento: por `rol.coverageId`, ya verificado arriba, y por el `memberId` de la sesión.
    prisma.coverageAssignment.findFirst({
      where: {
        coverageId: rol.coverageId,
        memberId: context.member.id,
        status: { in: [...ASSIGNMENT_LIVE_STATUSES] },
      },
      select: { id: true },
    }),
  ]);

  const candidato: CandidatoAConvocatoria = {
    tienePerfilActivo: perfilHabilitado(perfil),
    yaSePostulo: postulacionExistente !== null,
    yaEstaAsignado: asignacionViva !== null,
    convocatoriaStatus: call.status,
    cierreDePostulaciones: call.applicationsCloseAt,
    // La pantalla ya no le muestra el botón a quien no le corresponde, pero esto es la acción:
    // el formulario llega por POST y nada garantiza que venga de esa pantalla. La regla tiene
    // que estar acá o el filtro de visibilidad es una sugerencia del navegador.
    leCorresponde: leAlcanzaLaConvocatoria(call, {
      coverageZones: perfil?.coverageZones ?? [],
      specialties: perfil?.specialties ?? [],
    }),
  };

  const elegibilidad = puedePostularse(candidato, new Date());
  if (!elegibilidad.puede) return { error: elegibilidad.motivo, ok: null };

  const nombre = `${context.member.firstName} ${context.member.lastName}`.trim();

  try {
    await prisma.$transaction(async (tx) => {
      // aislamiento: `CoverageApplication` no tiene columna de workspace; la cuelga `callId`, que
      // es la convocatoria ya verificada contra este workspace.
      const postulacion = await tx.coverageApplication.create({
        data: {
          callId: call.id,
          roleId: rol.id,
          memberId: context.member.id,
          message,
          status: "RECIBIDA",
        },
      });
      await recordEvent(tx, {
        workspaceId: context.workspace.id,
        entityType: "APPLICATION",
        entityId: postulacion.id,
        type: "CREADA",
        toStatus: "RECIBIDA",
        actorUserId: user.id,
        actorLabel: nombre,
      });
    });
  } catch (error) {
    // **Solo el choque del índice único significa "ya te anotaste".** Atrapar cualquier error y
    // decir siempre lo mismo hacía que, con la base caída un segundo, Juan leyera «Ya te
    // anotaste.» y se quedara tranquilo mientras su postulación no existía y nadie lo iba a
    // llamar. Un mensaje amable que afirma algo falso es peor que un error.
    //
    // P2002 sí es la carrera que el comentario de arriba anticipa: entre que se pintó la pantalla
    // y que se apretó el botón, esta misma persona ya quedó anotada desde otra pestaña. El índice
    // único de `CoverageApplication` (roleId, memberId) es quien la frena de verdad.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { error: "Ya te anotaste.", ok: null };
    }
    console.error("[fotoffice][coberturas] no se pudo guardar la postulación", {
      callId: call.id,
      roleId: rol.id,
      detalle: error instanceof Error ? error.message : "error desconocido",
    });
    return { error: "No pudimos guardar tu respuesta. Probá de nuevo.", ok: null };
  }

  revalidatePath("/portal/coberturas");
  revalidatePath(`/portal/coberturas/${callId}`);

  return { error: null, ok: "¡Listo! Quedaste anotado. Quien gestiona el evento te va a avisar." };
}

/**
 * `aviso` no es un error: es lo que se le dice a quien ya había contestado.
 *
 * Va por un campo propio para que la pantalla lo muestre en gris y no en rojo. Apretar el botón
 * dos veces en el teléfono, o volver al enlace de WhatsApp al día siguiente, no es culpa de
 * nadie y no tiene por qué parecer una falla.
 */
export type ResponderInvitacionState = {
  error: string | null;
  ok: string | null;
  aviso: string | null;
};

/**
 * Confirmar la invitación, o avisar que no se puede.
 *
 * **Nadie responde la invitación de otro.** La consulta filtra por `memberId` —el de la sesión,
 * nunca uno que venga del formulario— y por `workspaceId`, los dos en el mismo `where`: una
 * invitación ajena no aparece, y el mensaje es el mismo que cuando el id no existe. Así la
 * respuesta no cuenta si esa invitación existe o no.
 *
 * El cambio de estado se escribe con un `updateMany` que exige `status: "INVITADA"` en su
 * propio `where`, y no con un `update` después de haberlo leído: entre la lectura y la
 * escritura hay una ventana, y en esa ventana entra justo el segundo toque del botón. Si el
 * `updateMany` no tocó ninguna fila es que alguien —esta misma persona desde otra pestaña, o la
 * coordinación cancelando la asignación— ya la movió, y entonces se avisa con calma en vez de
 * pisar la respuesta anterior.
 *
 * Al confirmar o al rechazar se recalcula qué le pasa a la convocatoria y a la cobertura, en la
 * misma transacción (ver `aplicarEfectosSobreLaBusqueda`): un rechazo devuelve el lugar libre,
 * así que la convocatoria vuelve a `PUBLICADA` y la cobertura a `BUSCANDO_EQUIPO`. Sin eso, un
 * rechazo deja la cobertura sin equipo y nadie se entera.
 *
 * **La institución sale del `assignmentId`**, por lo mismo que en la pantalla: resolverla desde
 * la persona hacía que la invitación de una institución fuera invisible para quien venía
 * "recordando" la otra, y el botón de "no puedo" devolvía "No encontramos esa invitación."
 */
export async function responderInvitacionAction(
  _prev: ResponderInvitacionState | undefined,
  formData: FormData,
): Promise<ResponderInvitacionState> {
  const user = await requireAuth();

  const assignmentId = formData.get("assignmentId")?.toString() ?? "";
  const respuesta = formData.get("respuesta")?.toString() ?? "";

  const enlace = await resolverEnlaceDeInvitacion({ userId: user.id, assignmentId });
  // Mismo mensaje para "no existe" y para "no es tuya": la respuesta no revela cuál de las dos.
  if (enlace.estado === "NO_EXISTE") {
    return { error: "No encontramos esa invitación.", ok: null, aviso: null };
  }
  if (enlace.estado === "SIN_ACCESO") {
    return { error: enlace.motivo.detalle, ok: null, aviso: null };
  }
  const context = { workspace: { id: enlace.workspaceId }, member: enlace.member };

  const asignacion = await prisma.coverageAssignment.findFirst({
    where: {
      id: assignmentId,
      memberId: context.member.id,
      coverage: { workspaceId: context.workspace.id },
    },
    // El rol y la cobertura son para el aviso a la coordinación: "confirmó Ana, como fotógrafa
    // principal, para la jornada del sábado". Un identificador no le dice nada a nadie.
    select: {
      id: true,
      status: true,
      coverageId: true,
      // `origin` y `roleId` son para poder cerrar la postulación de la que salió esta invitación
      // cuando la persona avisa que no puede (ver `retirarPostulacionDeLaInvitacion`).
      origin: true,
      roleId: true,
      role: { select: { name: true, startsAt: true } },
      coverage: { select: { title: true, startsAt: true } },
    },
  });
  // Mismo mensaje para "no existe" y para "no es tuya": la respuesta no revela cuál de las dos.
  if (!asignacion) {
    return { error: "No encontramos esa invitación.", ok: null, aviso: null };
  }

  const plan = planResponderInvitacion({
    assignmentStatus: asignacion.status,
    respuesta,
  });
  if (!plan.ok) {
    return plan.yaRespondida
      ? { error: null, ok: null, aviso: plan.aviso }
      : { error: plan.error, ok: null, aviso: null };
  }

  const transicion = assertAssignmentTransition({
    from: asignacion.status,
    to: plan.nuevoEstado,
  });
  if (!transicion.ok) return { error: transicion.error, ok: null, aviso: null };

  const nombre = `${context.member.firstName} ${context.member.lastName}`.trim();
  const ahora = new Date();
  const confirma = plan.nuevoEstado === "CONFIRMADA";

  /**
   * Todo lo del correo a la organización solicitante se decide ANTES de abrir la transacción.
   *
   * Ese correo rota el enlace de seguimiento, y rotar es irreversible: si no hay a quién
   * mandárselo o no hay con qué armar el enlace, rotar dejaría a la organización sin ningún
   * enlace vivo (ver `prepararAvisoDeEquipoCompleto`). Solo hace falta al confirmar: un "no
   * puedo" nunca completa un equipo.
   */
  const aviso = confirma
    ? await prepararAvisoDeEquipoCompleto({
        workspaceId: context.workspace.id,
        coverageId: asignacion.coverageId,
      })
    : null;

  let equipoQuedoConfirmado = false;

  try {
    await prisma.$transaction(async (tx) => {
      // aislamiento: por `asignacion.id`, leída arriba con `coverage: { workspaceId }`, y por el
      // `memberId` de la sesión, que viaja otra vez con la escritura.
      const tocadas = await tx.coverageAssignment.updateMany({
        where: { id: asignacion.id, memberId: context.member.id, status: "INVITADA" },
        data: {
          status: plan.nuevoEstado,
          respondedAt: ahora,
          confirmedAt: confirma ? ahora : null,
        },
      });
      if (tocadas.count === 0) throw new ConflictoDeEquipo(YA_RESPONDIDA);

      await recordEvent(tx, {
        workspaceId: context.workspace.id,
        entityType: "ASSIGNMENT",
        entityId: asignacion.id,
        type: "ESTADO_CAMBIADO",
        fromStatus: asignacion.status,
        toStatus: plan.nuevoEstado,
        actorUserId: user.id,
        actorLabel: nombre,
      });

      if (!confirma) {
        await retirarPostulacionDeLaInvitacion(tx, {
          workspaceId: context.workspace.id,
          origin: asignacion.origin,
          roleId: asignacion.roleId,
          memberId: context.member.id,
          actorUserId: user.id,
          actorLabel: nombre,
        });
      }

      const efectos = await aplicarEfectosSobreLaBusqueda(tx, {
        workspaceId: context.workspace.id,
        coverageId: asignacion.coverageId,
        actorUserId: user.id,
        actorLabel: nombre,
        avisoDeEquipoCompleto: aviso,
      });
      // Si fue ESTA respuesta la que completó el equipo, el enlace nuevo ya quedó escrito acá
      // adentro y el correo sale afuera, con la transacción cerrada.
      equipoQuedoConfirmado = efectos.coverageStatus === "EQUIPO_CONFIRMADO";
    });
  } catch (error) {
    if (error instanceof ConflictoDeEquipo) {
      return { error: null, ok: null, aviso: error.message };
    }
    throw error;
  }

  /**
   * Los dos correos salen DESPUÉS de que la transacción cerró, y ninguno puede voltearla.
   *
   * Si el proveedor de correo está caído, esta persona confirmó igual: el estado ya quedó bien y
   * `sendAndLogEmail` deja registrado el intento. Por eso tampoco se le devuelve ningún aviso de
   * fallo — que un correo interno no haya salido no es asunto de quien acaba de decir que sí, y
   * asustarla con un renglón rojo la haría dudar de si confirmó o no.
   */
  if (confirma) {
    await avisarConfirmacion({
      workspaceId: context.workspace.id,
      coverageId: asignacion.coverageId,
      coverageTitle: asignacion.coverage.title,
      startsAt: asignacion.coverage.startsAt,
      roleName: asignacion.role.name,
      personName: nombre,
      equipoCompleto: equipoQuedoConfirmado,
    });

    /**
     * Y acá nace el álbum de SmugMug del evento, si la institución lo tiene conectado.
     *
     * Va con los correos y por el mismo motivo: aceptar ya quedó escrito y cerrado, y nada de
     * afuera puede voltearlo. Si SmugMug está caído, el álbum se crea cuando acepte el próximo
     * voluntario, o desde la pantalla de emparejar; mientras tanto nadie se queda sin su lugar
     * confirmado por una caída ajena. Es uno por evento: `asegurarAlbumDeLaCobertura` no crea un
     * segundo cuando la entrega ya tiene el suyo.
     */
    await asegurarAlbumDeLaCobertura({
      workspaceId: context.workspace.id,
      coverageId: asignacion.coverageId,
      actorUserId: user.id,
      actorLabel: nombre,
    });
  }

  /**
   * Y si avisó que no puede, también sale un correo. **Esto no existía.**
   *
   * El aviso de que alguien confirma salía desde el primer día; el de que alguien no viene, no.
   * El lugar se liberaba bien en la base, pero quien gestiona el evento se enteraba sólo si
   * entraba a mirar la bandeja — que es justo lo que no hace quien está organizando otra cosa.
   */
  if (!confirma) {
    await avisarLugarLibre({
      workspaceId: context.workspace.id,
      coverageId: asignacion.coverageId,
      coverageTitle: asignacion.coverage.title,
      empieza: asignacion.role.startsAt ?? asignacion.coverage.startsAt,
      roleName: asignacion.role.name,
      personName: nombre,
      motivo: null,
    });

    // Si ésta era la última persona del equipo, el álbum vacío no tiene por qué quedar. Con una
    // foto adentro no se toca: ver `quizasBorrarElAlbum`.
    await quizasBorrarElAlbum({
      workspaceId: context.workspace.id,
      coverageId: asignacion.coverageId,
      actorUserId: user.id,
      actorLabel: nombre,
    });
  }

  if (equipoQuedoConfirmado && aviso) {
    await avisarEquipoCompleto(context.workspace.id, aviso);
  }

  revalidatePath("/portal/coberturas");
  revalidatePath(`/portal/coberturas/asignacion/${asignacion.id}`);

  return {
    error: null,
    ok: confirma
      ? "¡Gracias! Tu lugar en el equipo quedó confirmado. Nos vemos ese día."
      : "Gracias por avisarnos. Dejamos tu lugar libre para otra persona.",
    aviso: null,
  };
}

/**
 * Cuando alguien avisa que no puede, su postulación se retira.
 *
 * Sin esto, la asignación quedaba `RECHAZADA` —el lugar se liberaba bien— pero la postulación se
 * quedaba en `SELECCIONADA` para siempre: en «Tus postulaciones» la persona leía "Seleccionada",
 * que es exactamente lo contrario de lo que acababa de hacer. Tampoco la alcanzaba el cierre
 * automático del final (`postulacionesQueSeCierran` solo toca los estados vivos, y `SELECCIONADA`
 * no lo es), así que ese renglón no se arreglaba nunca.
 *
 * `RETIRADA` y no `NO_SELECCIONADA` porque son dos hechos distintos: una es "el equipo se
 * completó sin vos", la otra es "no puedo". Decirle a alguien que no fue elegida cuando fue ella
 * la que avisó es contarle mal su propia historia.
 *
 * **En la misma transacción que la respuesta**: las dos filas cuentan el mismo hecho, y si una se
 * escribe sin la otra el portal vuelve a mentir.
 *
 * Solo cuando la invitación salió de una postulación. A quien se invitó directo no hay ninguna
 * postulación que cerrar, y buscarla igual sería buscar algo que no existe.
 */
async function retirarPostulacionDeLaInvitacion(
  tx: Prisma.TransactionClient,
  input: {
    workspaceId: string;
    origin: string;
    roleId: string;
    memberId: string;
    actorUserId: number | null;
    actorLabel: string | null;
  },
): Promise<void> {
  if (input.origin !== "POSTULACION") return;

  // El aislamiento va por la convocatoria, que es quien lleva el `workspaceId`:
  // `CoverageApplication` no tiene esa columna.
  const postulacion = await tx.coverageApplication.findFirst({
    where: {
      roleId: input.roleId,
      memberId: input.memberId,
      call: { workspaceId: input.workspaceId },
    },
    select: { id: true, status: true },
  });
  if (!postulacion) return;

  // La máquina de estados decide, no un `if` escrito acá. Y si ya estaba retirada —o cerrada por
  // otro camino—, no hay nada que hacer: esto no pisa una resolución anterior.
  if (!assertApplicationTransition({ from: postulacion.status, to: "RETIRADA" }).ok) return;

  // aislamiento: por `postulacion`, leída acá arriba con `call: { workspaceId }` en su where.
  await tx.coverageApplication.update({
    where: { id: postulacion.id },
    data: { status: "RETIRADA" },
  });
  await recordEvent(tx, {
    workspaceId: input.workspaceId,
    entityType: "APPLICATION",
    entityId: postulacion.id,
    type: "ESTADO_CAMBIADO",
    fromStatus: postulacion.status,
    toStatus: "RETIRADA",
    actorUserId: input.actorUserId,
    actorLabel: input.actorLabel,
  });
}

/**
 * El aviso interno de que alguien confirmó su lugar.
 *
 * Va a los correos de la configuración del módulo y, si no hay ninguno, al de contacto de la
 * institución (ver `destinatariosDeCoordinacion`). Sin nadie configurado no sale para nadie, y
 * eso se registra: una confirmación que nadie mira es peor que un correo que falló, porque
 * nadie la va a reclamar.
 */
async function avisarConfirmacion(input: {
  workspaceId: string;
  coverageId: string;
  coverageTitle: string;
  startsAt: Date;
  roleName: string;
  personName: string;
  equipoCompleto: boolean;
}): Promise<void> {
  const [settings, contactEmail] = await Promise.all([
    loadSettings(input.workspaceId),
    loadWorkspaceContactEmail({ workspaceId: input.workspaceId }),
  ]);

  const destinatarios = destinatariosDeCoordinacion({
    notifyEmails: settings.notifyEmails,
    contactEmail,
  });

  if (destinatarios.length === 0) {
    console.warn(
      `Confirmación de equipo en la cobertura ${input.coverageId} del workspace ` +
        `${input.workspaceId}: no hay a quién avisarle (ni notifyEmails ni contactEmail).`,
    );
    return;
  }

  const base = appUrl();
  for (const destino of destinatarios) {
    await sendAndLogEmail({
      workspaceId: input.workspaceId,
      to: destino,
      templateKey: COVERAGE_EMAIL_KEYS.ASSIGNMENT_CONFIRMED,
      body: buildAssignmentConfirmedEmail({
        coverageTitle: input.coverageTitle,
        personName: input.personName,
        roleName: input.roleName,
        fechaLabel: fechaHoraArgentina(input.startsAt),
        equipoCompleto: input.equipoCompleto,
        panelUrl: base ? `${base}/coberturas/c/${input.coverageId}` : "",
      }),
    });
  }
}

/**
 * "Ya tenemos el equipo", a la organización que pidió la cobertura.
 *
 * Sale una sola vez, cuando la cobertura llega a `EQUIPO_CONFIRMADO` —no cuando la convocatoria
 * se pone `COMPLETA`, que es apenas "dejamos de buscar"—. El enlace de seguimiento que lleva ya
 * se rotó dentro de la transacción; acá solo se manda.
 */
async function avisarEquipoCompleto(
  workspaceId: string,
  aviso: AvisoDeEquipoCompleto,
): Promise<void> {
  const contexto = await loadWorkspaceEmailContext(workspaceId);
  await sendAndLogEmail({
    workspaceId: workspaceId,
    to: aviso.destinatario,
    templateKey: COVERAGE_EMAIL_KEYS.TEAM_COMPLETE,
    body: buildTeamCompleteEmail({
      context: contexto,
      publicCode: aviso.publicCode,
      eventTitle: aviso.eventTitle,
      contactName: aviso.contactName,
      fechaLabel: aviso.fechaLabel,
      city: aviso.city,
      trackingUrl: aviso.trackingUrl,
    }),
  });
}

export type BajarmeState = { error: string | null; ok: string | null };

/**
 * «Esta vez no voy a poder»: la persona que ya había dicho que sí avisa que no llega.
 *
 * **Es la única salida que el portal no tenía.** La invitación admite «esta vez no puedo»
 * mientras está sin contestar; después de confirmar, la única forma de salir del equipo era que
 * la coordinación sacara a la persona a mano. Quien no podía ir escribía por WhatsApp y esperaba
 * que alguien lo leyera, y si nadie lo leía el evento llegaba con un lugar que todos creían
 * cubierto.
 *
 * **Las 72 horas no bloquean nada acá.** `estadoDeLaBaja` devuelve `sobreLaHora` y eso cambia el
 * texto y la urgencia del correo, no el permiso: ver la cabecera de `baja-voluntario.ts`. Un
 * botón que desaparece faltando un día no consigue que la persona vaya, consigue que no avise.
 *
 * **Todo se vuelve a mirar acá**, igual que al postularse: la pantalla esconde el botón por
 * cortesía, pero dos pestañas abiertas es un caso real y `estadoDeLaBaja` es la única fuente de
 * verdad. El horario que se mira es el del rol si lo tiene, y si no el de la cobertura — la
 * misma regla que usa el calendario (`horarioQueAplica`), porque un rol de dos horas dentro de
 * una jornada entera tiene su propio «cuánto falta».
 */
export async function bajarmeDeLaActividadAction(
  _prev: BajarmeState | undefined,
  formData: FormData,
): Promise<BajarmeState> {
  const user = await requireAuth();

  const assignmentId = formData.get("assignmentId")?.toString() ?? "";
  // El motivo es opcional y lo escribe una persona apurada desde el teléfono: se recorta para
  // que no entre un texto enorme al historial, y se guarda `null` si quedó vacío.
  const motivo = formData.get("motivo")?.toString().trim().slice(0, MOTIVO_MAX) || null;

  const enlace = await resolverEnlaceDeInvitacion({ userId: user.id, assignmentId });
  // Mismo mensaje para "no existe" y para "no es tuya": la respuesta no revela cuál de las dos.
  if (enlace.estado === "NO_EXISTE") {
    return { error: "No encontramos esa actividad.", ok: null };
  }
  if (enlace.estado === "SIN_ACCESO") {
    return { error: enlace.motivo.detalle, ok: null };
  }
  const context = { workspace: { id: enlace.workspaceId }, member: enlace.member };

  const asignacion = await prisma.coverageAssignment.findFirst({
    where: {
      id: assignmentId,
      memberId: context.member.id,
      coverage: { workspaceId: context.workspace.id },
    },
    select: {
      id: true,
      status: true,
      coverageId: true,
      // Para cerrar la postulación de la que salió esta asignación, si salió de una.
      origin: true,
      roleId: true,
      role: { select: { name: true, startsAt: true } },
      coverage: { select: { title: true, startsAt: true, status: true } },
    },
  });
  if (!asignacion) {
    return { error: "No encontramos esa actividad.", ok: null };
  }

  const empieza = asignacion.role.startsAt ?? asignacion.coverage.startsAt;
  const estado = estadoDeLaBaja({
    assignmentStatus: asignacion.status,
    coverageStatus: asignacion.coverage.status,
    empieza,
    ahora: new Date(),
  });
  if (!estado.puede) return { error: estado.motivo, ok: null };

  const transicion = assertAssignmentTransition({ from: asignacion.status, to: "BAJA" });
  if (!transicion.ok) return { error: transicion.error, ok: null };

  const nombre = `${context.member.firstName} ${context.member.lastName}`.trim();

  try {
    await prisma.$transaction(async (tx) => {
      // aislamiento: por `asignacion.id`, leída arriba con `coverage: { workspaceId }`, y por el
      // `memberId` de la sesión, que viaja otra vez con la escritura. El `status` del `where`
      // es el control de concurrencia: si la coordinación la canceló mientras tanto, no se pisa.
      const tocadas = await tx.coverageAssignment.updateMany({
        where: {
          id: asignacion.id,
          memberId: context.member.id,
          status: { in: ["ACEPTADA", "CONFIRMADA"] },
        },
        data: { status: "BAJA" },
      });
      if (tocadas.count === 0) throw new ConflictoDeEquipo(BAJA_YA_RESUELTA);

      await recordEvent(tx, {
        workspaceId: context.workspace.id,
        entityType: "ASSIGNMENT",
        entityId: asignacion.id,
        type: "ESTADO_CAMBIADO",
        fromStatus: asignacion.status,
        toStatus: "BAJA",
        actorUserId: user.id,
        actorLabel: nombre,
        note: motivo,
      });

      // La misma razón que al responder «no puedo»: sin esto, la persona seguiría leyendo
      // "Seleccionada" en «Tus postulaciones» después de haberse bajado.
      await retirarPostulacionDeLaInvitacion(tx, {
        workspaceId: context.workspace.id,
        origin: asignacion.origin,
        roleId: asignacion.roleId,
        memberId: context.member.id,
        actorUserId: user.id,
        actorLabel: nombre,
      });

      // El lugar vuelve a estar libre: la cobertura regresa a «buscando equipo» y la
      // convocatoria que estaba completa se reabre sola. `BAJA` no está en
      // `ASSIGNMENT_LIVE_STATUSES`, así que el recuento de lugares ya la deja afuera.
      await aplicarEfectosSobreLaBusqueda(tx, {
        workspaceId: context.workspace.id,
        coverageId: asignacion.coverageId,
        actorUserId: user.id,
        actorLabel: nombre,
      });
    });
  } catch (error) {
    if (error instanceof ConflictoDeEquipo) {
      return { error: error.message, ok: null };
    }
    throw error;
  }

  // Afuera de la transacción y sin poder voltearla: si el proveedor de correo está caído, la
  // persona se bajó igual. Tampoco se le devuelve el fallo — que un aviso interno no salga no
  // es asunto de quien acaba de avisar.
  await avisarLugarLibre({
    workspaceId: context.workspace.id,
    coverageId: asignacion.coverageId,
    coverageTitle: asignacion.coverage.title,
    empieza,
    roleName: asignacion.role.name,
    personName: nombre,
    motivo,
  });

  // Si con esta baja no quedó nadie, el álbum vacío se va. Con fotos adentro queda y le llega un
  // aviso a la coordinación.
  await quizasBorrarElAlbum({
    workspaceId: context.workspace.id,
    coverageId: asignacion.coverageId,
    actorUserId: user.id,
    actorLabel: nombre,
  });

  revalidatePath("/portal/coberturas");
  revalidatePath(`/portal/coberturas/asignacion/${asignacion.id}`);

  return { error: null, ok: textosDeLaBaja(estado.sobreLaHora).confirmacion };
}

/**
 * «Se liberó un lugar», a la coordinación y a quien gestiona el evento.
 *
 * Sale por los dos caminos: cuando alguien contesta «esta vez no puedo» a una invitación y
 * cuando alguien que ya había confirmado se da de baja. Para quien lee, el hecho es el mismo —
 * hay un lugar que cubrir— y lo que cambia es cuánto tiempo queda, que es justo lo que el correo
 * pone adelante.
 *
 * Los destinatarios son los de siempre (`destinatariosDeCoordinacion`: las casillas configuradas
 * del módulo, y si no hay ninguna, la de contacto de la institución) más la persona que figura
 * como gestora de ESTA cobertura, si tiene una y si no está ya en la lista. Es quien recibió el
 * pedido y quien va a tener que salir a cubrir el lugar: que el aviso dependa de que alguien
 * haya configurado una casilla genérica lo dejaría afuera.
 */
async function avisarLugarLibre(input: {
  workspaceId: string;
  coverageId: string;
  coverageTitle: string;
  /** Hora de reloj: el horario del rol si lo tiene, si no el de la cobertura. */
  empieza: Date;
  roleName: string;
  personName: string;
  motivo: string | null;
}): Promise<void> {
  const [settings, contactEmail, gestor] = await Promise.all([
    loadSettings(input.workspaceId),
    loadWorkspaceContactEmail({ workspaceId: input.workspaceId }),
    loadCoverageCoordinatorEmail({
      workspaceId: input.workspaceId,
      coverageId: input.coverageId,
    }),
  ]);

  const destinatarios = destinatariosDeCoordinacion({
    notifyEmails: [...settings.notifyEmails, ...(gestor ? [gestor] : [])],
    contactEmail,
  });

  if (destinatarios.length === 0) {
    console.warn(
      `Se liberó un lugar en la cobertura ${input.coverageId} del workspace ` +
        `${input.workspaceId}: no hay a quién avisarle (ni notifyEmails ni contactEmail).`,
    );
    return;
  }

  const base = appUrl();
  const body = buildAssignmentWithdrawnEmail({
    coverageTitle: input.coverageTitle,
    personName: input.personName,
    roleName: input.roleName,
    fechaLabel: fechaHoraArgentina(input.empieza),
    horasQueFaltan: horasHastaElEvento(input.empieza, new Date()),
    motivo: input.motivo,
    panelUrl: base ? `${base}/coberturas/c/${input.coverageId}` : "",
  });

  for (const destino of destinatarios) {
    await sendAndLogEmail({
      workspaceId: input.workspaceId,
      to: destino,
      templateKey: COVERAGE_EMAIL_KEYS.ASSIGNMENT_WITHDRAWN,
      body,
    });
  }
}
