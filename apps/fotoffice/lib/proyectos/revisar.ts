import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { nombreDeContacto } from "@/lib/pedidos/nombre-contacto";
import type { CtxProyectos } from "./acceso";
import { decisionValida, fechaDeCierre, vencimientoDesde, type DecisionRevision, type FilaRevisar } from "./revisar-puro";

export type { FilaRevisar };

/**
 * Bandeja «Para revisar»: los proyectos viejos que quedaron abiertos (sobre todo los migrados de
 * Alboom). Mientras tienen `revisarDesde` no se ven en los tableros ni cuentan como vencidos.
 *
 * Resolver uno escribe directo sobre su recorrido, sin pasar por el motor: es poner al día algo
 * histórico, así que no hay candado del saldo, ni tareas obligatorias, ni avisos al cliente.
 */


const TOPE = 1000;

export async function cargarBandejaRevisar(workspaceId: string): Promise<FilaRevisar[]> {
  const proyectos = await prisma.fotofficeProyecto.findMany({
    where: { workspaceId, revisarDesde: { not: null } },
    select: {
      id: true,
      number: true,
      name: true,
      eventDate: true,
      updatedAt: true,
      suspendedAt: true,
      circuit: { select: { name: true } },
      client: { select: { firstName: true, lastName: true, businessName: true } },
    },
    orderBy: [{ eventDate: { sort: "desc", nulls: "last" } }, { id: "asc" }],
    take: TOPE,
  });
  if (proyectos.length === 0) return [];
  const journeys = await prisma.fotofficeJourney.findMany({
    where: { workspaceId, subjectType: "PROYECTO", subjectId: { in: proyectos.map((p) => p.id) }, stageId: { not: null } },
    select: { subjectId: true, enteredStageAt: true, stage: { select: { name: true } } },
  });
  const recorridoDe = new Map(journeys.map((j) => [j.subjectId, j]));
  return proyectos.map((p) => {
    const j = recorridoDe.get(p.id);
    return {
      id: p.id,
      numero: p.number,
      nombre: p.name,
      cliente: nombreDeContacto(p.client),
      flujo: p.circuit.name,
      etapa: j?.stage?.name ?? null,
      evento: p.eventDate ? p.eventDate.toISOString().slice(0, 10) : null,
      ultimoMovimiento: (j?.enteredStageAt ?? p.updatedAt).toISOString().slice(0, 10),
      suspendido: p.suspendedAt !== null,
    };
  });
}

const NOTA: Record<DecisionRevision, string> = {
  ENTREGADO: "Cerrado como entregado desde «Para revisar».",
  CANCELADO: "Cerrado como cancelado desde «Para revisar».",
  PENDIENTE: "Sigue pendiente: vuelve al tablero desde «Para revisar».",
};

/**
 * Resuelve proyectos de la bandeja. ENTREGADO / CANCELADO cierran el recorrido abierto (outcome
 * TERMINADO / CANCELADO, con `fecha` "aaaa-mm-dd" o ahora). PENDIENTE lo devuelve a su tablero:
 * saca la suspensión y el plazo de la etapa se cuenta desde hoy. Siempre limpia `revisarDesde`.
 * Sólo toca proyectos del workspace que están en la bandeja.
 */
export async function resolverRevision(
  ctx: CtxProyectos,
  ids: unknown,
  decision: unknown,
  fecha: unknown,
  ahora: Date,
): Promise<{ ok: true; resueltos: number } | { ok: false; error: string }> {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500 || !ids.every((x) => typeof x === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(x))) {
    return { ok: false, error: "Elegí al menos un proyecto." };
  }
  if (!decisionValida(decision)) return { ok: false, error: "Esa opción no existe." };
  const cierre = fechaDeCierre(fecha, ahora);
  if (cierre === null) return { ok: false, error: "La fecha no es válida." };

  const proyectos = await prisma.fotofficeProyecto.findMany({
    where: { workspaceId: ctx.workspaceId, id: { in: ids as string[] }, revisarDesde: { not: null } },
    select: { id: true },
  });
  const validos = proyectos.map((p) => p.id);
  if (validos.length === 0) return { ok: false, error: "Esos proyectos ya no están en la bandeja." };

  await prisma.$transaction(
    async (tx: Prisma.TransactionClient) => {
      const journeys = await tx.fotofficeJourney.findMany({
        where: { workspaceId: ctx.workspaceId, subjectType: "PROYECTO", subjectId: { in: validos }, stageId: { not: null } },
        select: { id: true, stageId: true, stage: { select: { days: true } } },
      });
      for (const j of journeys) {
        if (decision === "PENDIENTE") {
          await tx.fotofficeJourney.update({
            where: { id: j.id },
            data: { enteredStageAt: ahora, stageDueAt: vencimientoDesde(ahora, j.stage?.days ?? 0) },
          });
        } else {
          const outcome = decision === "ENTREGADO" ? "TERMINADO" : "CANCELADO";
          await tx.fotofficeJourney.update({ where: { id: j.id }, data: { stageId: null, stageDueAt: null, outcome, closedAt: cierre } });
        }
        await tx.fotofficeJourneyStep.create({
          data: {
            journeyId: j.id,
            fromStageId: j.stageId,
            toStageId: decision === "PENDIENTE" ? j.stageId : null,
            outcome: decision === "PENDIENTE" ? null : decision === "ENTREGADO" ? "TERMINADO" : "CANCELADO",
            note: NOTA[decision],
            actorUserId: ctx.userId,
            actorLabel: ctx.userLabel,
            createdAt: decision === "PENDIENTE" ? ahora : cierre,
          },
        });
      }
      await tx.fotofficeProyecto.updateMany({
        where: { workspaceId: ctx.workspaceId, id: { in: validos } },
        data: decision === "PENDIENTE" ? { revisarDesde: null, suspendedAt: null, suspendReason: null } : { revisarDesde: null },
      });
    },
    { timeout: 30_000 },
  );
  return { ok: true, resueltos: validos.length };
}

/** «Mandar a revisar» desde la ficha: el proyecto sale de los tableros hasta que alguien decida. */
export async function mandarARevisar(ctx: CtxProyectos, proyectoId: unknown, ahora: Date): Promise<{ ok: true } | { ok: false; error: string }> {
  if (typeof proyectoId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(proyectoId)) return { ok: false, error: "No encontramos ese proyecto." };
  const r = await prisma.fotofficeProyecto.updateMany({ where: { workspaceId: ctx.workspaceId, id: proyectoId, revisarDesde: null }, data: { revisarDesde: ahora } });
  return r.count === 1 ? { ok: true } : { ok: false, error: "Ese proyecto ya está en «Para revisar»." };
}
