import { prisma } from "@repo/db";

import { recordPlatformAudit } from "../access/super-admin";
import { enqueueTransactionalEmail } from "../notifications/outbox";
import { avisarInvitacionAlJurado } from "./avisosDeInvitacion";
import { createDirectoryInvitationTx } from "./directoryInvitationService";
import { aprobar } from "./directoryReview";
import { agruparPorConcurso, laAnotacionEsDe, MARCA_DE_TELEFONO } from "./invitacionAnticipada";

/**
 * Se llama al confirmar el correo de un jurado. Si un organizador lo había
 * anotado de antemano, aprueba su ficha y le manda la invitación a calificar.
 *
 * Aprueba sola porque el organizador ya respondió por esa persona al anotarla:
 * es la misma regla que hace nacer aprobada a una ficha que crea un
 * organizador (`estadoInicialParaAlta`).
 *
 * Nunca lanza: si algo falla, la ficha queda pendiente de revisión como
 * siempre y nadie se pierde.
 */
export async function aplicarInvitacionesAnticipadas(email: string): Promise<{ invitaciones: number }> {
  try {
    const cuenta = await prisma.fotorankJudgeAccount.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        emailVerifiedAt: true,
        accountStatus: true,
        profile: {
          select: {
            id: true,
            firstName: true,
            phone: true,
            publicSlug: true,
            directoryReviewStatus: true,
            wantsDirectoryListing: true,
          },
        },
      },
    });
    if (!cuenta?.profile || !cuenta.emailVerifiedAt || cuenta.accountStatus !== "ACTIVE") {
      return { invitaciones: 0 };
    }
    // Una ficha rechazada no se aprueba sola: alguien la miró y dijo que no.
    if (cuenta.profile.directoryReviewStatus === "REJECTED") return { invitaciones: 0 };

    const candidatas = await prisma.fotorankJudgeInvitation.findMany({
      where: {
        invitationStatus: "DRAFT",
        judgeAccountId: null,
        expiresAt: { gt: new Date() },
        OR: [
          { email: { equals: cuenta.email, mode: "insensitive" } },
          { email: { startsWith: MARCA_DE_TELEFONO } },
        ],
      },
      select: {
        id: true,
        email: true,
        organizationId: true,
        contestId: true,
        categoryId: true,
        sentByUserId: true,
      },
    });
    const propias = candidatas.filter((f) =>
      laAnotacionEsDe(f.email, { email: cuenta.email, telefono: cuenta.profile!.phone }),
    );
    if (propias.length === 0) return { invitaciones: 0 };

    const perfil = cuenta.profile;
    const quienInvito = propias[0]!.sentByUserId;
    if (perfil.directoryReviewStatus !== "APPROVED") {
      // Para invitar hace falta estar en el directorio: lo pide la invitación.
      const efecto = aprobar({
        estado: perfil.directoryReviewStatus,
        emailVerificado: true,
        quiereEstarEnElDirectorio: true,
      });
      await prisma.fotorankJudgeProfile.update({
        where: { id: perfil.id },
        data: {
          directoryReviewStatus: efecto.estado,
          isPublic: efecto.isPublic,
          isListedInProfessionalDirectory: efecto.isListedInProfessionalDirectory,
          wantsDirectoryListing: true,
          directoryReviewedAt: new Date(),
          directoryReviewedByUserId: quienInvito,
          directoryReviewNotes: "Aprobada sola: el organizador la había invitado de antemano.",
        },
      });
      await recordPlatformAudit({
        actorUserId: quienInvito,
        action: "JUDGE_DIRECTORY_APPROVED",
        metadata: { judgeProfileId: perfil.id, judgeAccountId: cuenta.id, origen: "INVITACION_ANTICIPADA" },
      });
      await enqueueTransactionalEmail({
        kind: "JUDGE_DIRECTORY_REVIEWED",
        toEmail: cuenta.email,
        payload: { firstName: perfil.firstName, resultado: "aprobada", publicSlug: perfil.publicSlug },
      });
    } else if (!perfil.wantsDirectoryListing) {
      await prisma.fotorankJudgeProfile.update({
        where: { id: perfil.id },
        data: { wantsDirectoryListing: true, isListedInProfessionalDirectory: true },
      });
    }

    let invitaciones = 0;
    for (const grupo of agruparPorConcurso(propias)) {
      const concurso = await prisma.fotorankContest.findUnique({
        where: { id: grupo.contestId },
        select: { title: true },
      });
      const r = await createDirectoryInvitationTx({
        organizationId: grupo.organizationId,
        contestId: grupo.contestId,
        judgeAccountId: cuenta.id,
        sentByUserId: grupo.sentByUserId,
        message: `Hola ${perfil.firstName}, gracias por sumarte como jurado de ${concurso?.title ?? "este concurso"}. Ya podés aceptar la invitación y empezar a calificar.`,
        proposedRoleLabel: "Jurado",
        compensationOfferedText: null,
        organizerAcceptedExternalPaymentDisclaimer: true,
        categoryIds: grupo.categoryIds,
        methodType: "CRITERIA_BASED",
        methodConfigJson: {},
        assignmentType: "PRIMARY",
      });
      if (!r.ok) {
        console.error("FOTORANK INVITACION ANTICIPADA NO SALIO", grupo.contestId, r.error);
        continue;
      }
      await prisma.fotorankJudgeInvitation.updateMany({
        where: { id: { in: grupo.filaIds } },
        data: { invitationStatus: "ACCEPTED", acceptedAt: new Date(), judgeAccountId: cuenta.id },
      });
      await avisarInvitacionAlJurado(r.id);
      invitaciones++;
    }
    return { invitaciones };
  } catch (err: unknown) {
    console.error("FOTORANK INVITACION ANTICIPADA ERROR", err);
    return { invitaciones: 0 };
  }
}
