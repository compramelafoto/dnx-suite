import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { PROJECTS_MODULE_KEY } from "@/lib/proyectos/acceso";
import { hrefVerEnFicha } from "../detalle-en-ficha";
import { whereCorte, type Proveedor } from "../linea-de-tiempo";
import { filas } from "./comun";

const PREFIJO = "proyectos:";

/** Cómo se lee un paso del recorrido de un proyecto. */
function tituloDePaso(proyecto: string, p: { outcome: string | null; note: string | null; fromStageId: string | null; toStageId: string | null; fromStage: { name: string } | null; toStage: { name: string } | null }): string {
  if (p.outcome === "TERMINADO") return `${proyecto}: se cerró como entregado`;
  if (p.outcome === "CANCELADO") return `${proyecto}: se canceló`;
  if (p.fromStageId && p.fromStageId === p.toStageId && p.note) return `${proyecto}: ${p.note}`;
  if (!p.fromStage && p.toStage) return `${proyecto}: empezó en ${p.toStage.name}`;
  if (p.fromStage && p.toStage) return `${proyecto}: pasó de ${p.fromStage.name} a ${p.toStage.name}`;
  return p.note ? `${proyecto}: ${p.note}` : `${proyecto}: movimiento`;
}

/** Los pasos de los proyectos del cliente: cada cambio de etapa, cierre o cancelación, con quién lo hizo. */
export const proveedorProyectos: Proveedor = {
  clave: "proyectos",
  tipo: "proyectos",
  moduloVer: PROJECTS_MODULE_KEY,
  async traer(ctx, persona, antesDe, take, opciones) {
    if (!persona.clientId) return [];
    const proyectos = await prisma.fotofficeProyecto.findMany({ where: { workspaceId: ctx.workspaceId, clientId: persona.clientId }, select: { id: true, name: true } });
    if (proyectos.length === 0) return [];
    const nombre = new Map(proyectos.map((p) => [p.id, p.name]));
    const journeys = await prisma.fotofficeJourney.findMany({
      where: { workspaceId: ctx.workspaceId, subjectType: "PROYECTO", subjectId: { in: proyectos.map((p) => p.id) } },
      select: { id: true, subjectId: true },
    });
    if (journeys.length === 0) return [];
    const proyectoDe = new Map(journeys.map((j) => [j.id, j.subjectId]));
    const pasos = await prisma.fotofficeJourneyStep.findMany({
      where: {
        journeyId: { in: journeys.map((j) => j.id) },
        AND: [whereCorte("createdAt", PREFIJO, antesDe, opciones?.idTope) as Prisma.FotofficeJourneyStepWhereInput],
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: filas(take),
      select: {
        id: true,
        journeyId: true,
        createdAt: true,
        actorLabel: true,
        outcome: true,
        note: true,
        fromStageId: true,
        toStageId: true,
        fromStage: { select: { name: true } },
        toStage: { select: { name: true } },
      },
    });
    return pasos.map((p) => {
      const proyectoId = proyectoDe.get(p.journeyId)!;
      return {
        id: `${PREFIJO}${p.id}`,
        tipo: "proyectos" as const,
        fecha: p.createdAt,
        actor: p.actorLabel || null,
        titulo: tituloDePaso(nombre.get(proyectoId) ?? "Proyecto", p),
        enlace: hrefVerEnFicha(persona.clientId!, "proyecto", proyectoId),
      };
    });
  },
};
