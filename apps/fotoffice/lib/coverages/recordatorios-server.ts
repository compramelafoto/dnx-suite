import "server-only";
import { prisma } from "@repo/db";
import { COVERAGE_EMAIL_KEYS } from "@/lib/communications/constants";
import { loadWorkspaceEmailContext } from "@/lib/communications/load-workspace-signature";
import { sendAndLogEmail } from "@/lib/communications/send-and-log";
import { appUrl } from "@/lib/app-url";
import { buildAssignmentReminderEmail } from "./emails";
import { recordEvent } from "./events";
import { fechaHoraArgentina } from "./format";
import { HORAS_DE_AVISO, necesitaRecordatorio } from "./recordatorios";
import {
  loadAsignacionesParaRecordar,
  loadAsignacionesYaRecordadas,
} from "./repository";

/**
 * La pasada diaria que manda el recordatorio de tres días a quien va a cubrir una actividad.
 *
 * **Es lo que vuelve posible pedir 72 horas de aviso**: ver la cabecera de `recordatorios.ts`.
 * Pedirle a alguien que avise con tres días de anticipación si no va a poder ir sólo funciona si
 * tres días antes se acuerda de que se anotó.
 *
 * **Idempotente por el historial de la asignación**, no por `SentEmailLog`: el evento
 * `RECORDATORIO_ENVIADO` se escribe sólo cuando el envío salió, así que una caída del proveedor
 * de correo se reintenta mañana en vez de perderse, y una pasada que corre dos veces el mismo día
 * no manda nada dos veces.
 *
 * **Cada persona está aislada.** Si a una le falla el envío, las demás siguen: una pasada que se
 * corta en la tercera fila deja a las otras veinte sin su recordatorio y nadie se entera hasta
 * que el evento llega sin fotógrafo.
 *
 * Nunca lanza por un envío: devuelve el resumen para que la tarea lo registre.
 */
export async function enviarRecordatoriosDeCoberturas(tope: number): Promise<{
  mirados: number;
  enviados: number;
  sinSalir: number;
}> {
  const candidatos = await loadAsignacionesParaRecordar({
    horasDeAviso: HORAS_DE_AVISO,
    tope,
  });
  if (candidatos.length === 0) return { mirados: 0, enviados: 0, sinSalir: 0 };

  const yaRecordadas = await loadAsignacionesYaRecordadas({
    workspaceIds: [...new Set(candidatos.map((c) => c.coverage.workspaceId))],
    assignmentIds: candidatos.map((c) => c.id),
  });

  // Un solo instante para toda la pasada: si se leyera `new Date()` por fila, dos asignaciones
  // del mismo evento podrían caer a distinto lado de la ventana en la misma corrida.
  const ahora = new Date();
  const base = appUrl();
  // La firma se arma igual para todas las personas de una misma institución, y una pasada típica
  // es de pocas instituciones: sin esta caché serían decenas de consultas idénticas.
  const contextos = new Map<string, Awaited<ReturnType<typeof loadWorkspaceEmailContext>>>();

  let enviados = 0;
  let sinSalir = 0;

  for (const asignacion of candidatos) {
    // El horario que de verdad aplica: el del rol si lo tiene, si no el del evento. La consulta
    // filtró por el de la cobertura, que es más ancho a propósito (ver el repositorio).
    const empieza = asignacion.role.startsAt ?? asignacion.coverage.startsAt;
    const corresponde = necesitaRecordatorio({
      assignmentStatus: asignacion.status,
      coverageStatus: asignacion.coverage.status,
      empieza,
      ahora,
      yaSeEnvio: yaRecordadas.has(asignacion.id),
    });
    if (!corresponde) continue;

    const workspaceId = asignacion.coverage.workspaceId;
    // `email` no es `null`: la consulta sólo trae a quien lo tiene cargado.
    const destinatario = asignacion.member.email;
    if (!destinatario) continue;

    try {
      let contexto = contextos.get(workspaceId);
      if (!contexto) {
        contexto = await loadWorkspaceEmailContext(workspaceId);
        contextos.set(workspaceId, contexto);
      }

      const resultado = await sendAndLogEmail({
        workspaceId,
        to: destinatario,
        templateKey: COVERAGE_EMAIL_KEYS.ASSIGNMENT_REMINDER,
        body: buildAssignmentReminderEmail({
          context: contexto,
          greetingName: asignacion.member.firstName,
          coverageTitle: asignacion.coverage.title,
          roleName: asignacion.role.name,
          fechaLabel: fechaHoraArgentina(empieza),
          city: asignacion.coverage.city,
          // A la pantalla de la actividad: ahí están los detalles del día y el botón para avisar
          // que esta vez no puede.
          assignmentUrl: base ? `${base}/portal/coberturas/asignacion/${asignacion.id}` : "",
        }),
      });

      if (resultado.status !== "SENT") {
        // Sin marca: mañana se vuelve a intentar. Que el proveedor esté caído no puede dejar a
        // esta persona sin recordatorio para siempre.
        sinSalir += 1;
        continue;
      }

      await recordEvent(prisma, {
        workspaceId,
        entityType: "ASSIGNMENT",
        entityId: asignacion.id,
        type: "RECORDATORIO_ENVIADO",
        // Lo mandó la tarea, no una persona: `actorLabel` en `null` es como el historial dice
        // "el sistema".
        actorUserId: null,
        actorLabel: null,
      });
      enviados += 1;
    } catch (error) {
      // Una fila que rompe no se lleva puestas a las demás. No se registra el correo ni el
      // nombre: el log de una tarea no es lugar para datos de nadie.
      console.error("[coberturas][recordatorios] falló una asignación", {
        assignmentId: asignacion.id,
        error: error instanceof Error ? error.message : "error desconocido",
      });
      sinSalir += 1;
    }
  }

  return { mirados: candidatos.length, enviados, sinSalir };
}
