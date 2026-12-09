"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@repo/db";
import { COVERAGE_EMAIL_KEYS } from "@/lib/communications/constants";
import { loadWorkspaceEmailContext } from "@/lib/communications/load-workspace-signature";
import { sendAndLogEmail } from "@/lib/communications/send-and-log";
import { requireCoveragesCoordinator } from "@/lib/coverages/access";
import {
  candidatosACoordinar,
  planAsignarCoordinador,
  referenciaParaLaOrganizacion,
} from "@/lib/coverages/coordinador";
import { buildCoordinatorAssignedEmail, contactGreetingName } from "@/lib/coverages/emails";
import { recordEvent } from "@/lib/coverages/events";
import {
  loadCoordinationRoster,
  loadCoverageParaAvisoDeEquipo,
} from "@/lib/coverages/repository";

/**
 * Asignar, cambiar o quitar quien coordina una cobertura.
 *
 * **Vive en su propio archivo y no en `actions.ts`** por una razón prosaica: el correo de la
 * convocatoria se estaba reescribiendo en paralelo (PR #1306) y ese archivo era parte del
 * cambio. Separarlo deja las dos ramas sin pisarse. Si algún día las dos cosas están asentadas,
 * mudar esta función a `actions.ts` es mover el bloque y nada más.
 *
 * **Asignar no reparte permisos.** Coordinar sigue siendo la acción `coverages.coordinate`, que
 * vale para toda la institución: cualquiera que la tenga sigue pudiendo aprobar, convocar y armar
 * el equipo de esta misma cobertura, figure o no acá. Lo único que se guarda es a quién nombrar
 * (ver `lib/coverages/coordinador.ts`).
 */
export type CoordinadorState = { error: string | null; ok: string | null; warn?: string | null };

export async function asignarCoordinadorAction(
  _prev: CoordinadorState | undefined,
  formData: FormData,
): Promise<CoordinadorState> {
  const { user, workspace } = await requireCoveragesCoordinator();
  const coverageId = formData.get("coverageId")?.toString() ?? "";

  /**
   * El desplegable postea un id de usuario, o vacío para "sin coordinador".
   *
   * Un valor que no es un número entero se rechaza acá y no se deja llegar al `update`: ahí
   * cortaría con un error de sistema en vez de con un aviso legible. Es el mismo cuidado que ya
   * toma `planGenerarCobertura` con las vacantes.
   */
  const crudo = formData.get("coordinatorUserId")?.toString()?.trim() ?? "";
  const coordinatorUserId = crudo === "" ? null : Number(crudo);
  if (coordinatorUserId !== null && !Number.isInteger(coordinatorUserId)) {
    return { error: "No entendimos a quién elegiste. Probá de nuevo.", ok: null };
  }

  const cobertura = await prisma.coverage.findFirst({
    where: { id: coverageId, workspaceId: workspace.id },
    select: { id: true, status: true, coordinatorUserId: true },
  });
  if (!cobertura) return { error: "No encontramos esa cobertura.", ok: null };

  // Quién puede coordinar acá se vuelve a resolver en el servidor, con los datos de este
  // instante: la pantalla ofrece sólo a esas personas, pero eso es cortesía. Un `userId` escrito
  // a mano en el formulario —o alguien a quien le revocaron el rol mientras la pantalla estaba
  // abierta— cae en el mensaje de `planAsignarCoordinador`.
  const roster = await loadCoordinationRoster({ workspaceId: workspace.id });
  const candidatos = candidatosACoordinar({ ...roster, ahora: new Date() });
  const elegido =
    coordinatorUserId === null
      ? null
      : (candidatos.find((c) => c.userId === coordinatorUserId) ?? null);

  const plan = planAsignarCoordinador({
    coverageStatus: cobertura.status,
    coordinatorUserId,
    esCandidato: elegido !== null,
  });
  if (!plan.ok) return { error: plan.error, ok: null };

  // Guardar lo mismo que ya estaba no es un error, pero tampoco es un cambio: sin esto, apretar
  // dos veces le mandaría a la organización dos correos diciendo exactamente lo mismo.
  if (cobertura.coordinatorUserId === coordinatorUserId) {
    return {
      error: null,
      ok: elegido
        ? `${elegido.nombre} ya coordinaba esta cobertura: no cambiamos nada.`
        : "Esta cobertura ya estaba sin coordinador: no cambiamos nada.",
    };
  }

  const teniaCoordinador = cobertura.coordinatorUserId !== null;

  await prisma.$transaction(async (tx) => {
    // `updateMany` con el workspace en el `where`, no un `update` por id: la cobertura se leyó
    // afuera de esta transacción y así el aislamiento vuelve a viajar con la escritura, sin
    // gastar una de las excepciones declaradas del módulo. Mismo criterio que
    // `aplicarEfectosSobreLaBusqueda` con `coverageRequest`.
    await tx.coverage.updateMany({
      where: { id: cobertura.id, workspaceId: workspace.id },
      data: { coordinatorUserId },
    });
    await recordEvent(tx, {
      workspaceId: workspace.id,
      entityType: "COVERAGE",
      entityId: cobertura.id,
      type: "COORDINADOR_ASIGNADO",
      actorUserId: user.id,
      actorLabel: user.name ?? user.email,
      // El nombre va en la nota, no sólo el id: el historial tiene que seguir entendiéndose
      // dentro de dos años, aunque esa persona ya no esté en la institución (ver `recordEvent`).
      note: elegido ? `Coordina ${elegido.nombre}` : "Quedó sin coordinador asignado",
    });
  });

  // El correo sale DESPUÉS y AFUERA de la transacción, como el resto de los avisos del módulo:
  // que el proveedor esté caído no puede deshacer una asignación que ya se guardó.
  let warn: string | null = null;
  if (elegido) {
    warn = await avisarALaOrganizacion({
      workspaceId: workspace.id,
      coverageId: cobertura.id,
      nombre: elegido.nombre,
    });
  } else if (teniaCoordinador) {
    // Quitar no manda correo: no hay ninguna referencia nueva que dar, y escribirle a la
    // organización "ya no hay nadie" la deja peor que antes. Pero su correo anterior sigue
    // nombrando a la persona que salió, así que quien coordina tiene que saberlo.
    warn =
      "La organización ya tenía el nombre de la persona anterior y no le avisamos del cambio. Asigná a alguien para que sepa a quién llamar.";
  }

  revalidatePath(`/coberturas/c/${cobertura.id}`);
  return {
    error: null,
    ok: elegido
      ? `Listo: ${elegido.nombre} coordina esta cobertura.`
      : "Esta cobertura quedó sin coordinador asignado.",
    warn,
  };
}

/**
 * Le dice a la organización solicitante con quién hablar.
 *
 * Devuelve el `warn` para la pantalla, o `null` si salió bien. Sin correo cargado en la ficha de
 * la organización el aviso no sale y se lo dice a quien coordina, en vez de dar por hecho que la
 * organización se enteró: es el mismo criterio del resto de los avisos del módulo.
 *
 * **No lleva enlace de seguimiento.** Ver `buildCoordinatorAssignedEmail`: el token crudo del
 * enlace que la organización ya tiene no se puede recuperar, y emitir uno nuevo mataría el que
 * funciona.
 */
async function avisarALaOrganizacion(input: {
  workspaceId: string;
  coverageId: string;
  nombre: string;
}): Promise<string | null> {
  const referencia = referenciaParaLaOrganizacion(input.nombre);
  if (!referencia) return null;

  const cobertura = await loadCoverageParaAvisoDeEquipo({
    workspaceId: input.workspaceId,
    coverageId: input.coverageId,
  });
  const solicitud = cobertura?.request;
  const destino = solicitud?.client.email?.trim();
  if (!solicitud || !destino) {
    return "Lo guardamos, pero la organización no tiene correo cargado, así que no pudimos avisarle.";
  }

  const contexto = await loadWorkspaceEmailContext(input.workspaceId);
  const resultado = await sendAndLogEmail({
    workspaceId: input.workspaceId,
    to: destino,
    templateKey: COVERAGE_EMAIL_KEYS.COORDINATOR_ASSIGNED,
    body: buildCoordinatorAssignedEmail({
      context: contexto,
      publicCode: solicitud.publicCode,
      eventTitle: solicitud.eventTitle,
      contactName: contactGreetingName(solicitud.client),
      referencia,
    }),
  });

  return resultado.status === "SENT"
    ? null
    : "Lo guardamos, pero el correo a la organización no salió. Está registrado.";
}
