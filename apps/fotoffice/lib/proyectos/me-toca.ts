import "server-only";
import { prisma } from "@repo/db";
import { puede } from "@/lib/access/policy";
import { resolverAcceso } from "@/lib/access/acceso";
import { isModuleEnabledForWorkspace } from "@/lib/modules/gating";
import { PROJECTS_MODULE_KEY } from "./acceso";
import { ordenarMeToca, type TrabajoAMiCargo } from "./avisos-equipo-puro";

export type MeToca = TrabajoAMiCargo & { dias: number | null };

/** Tope de trabajos del bloque (los más urgentes). */
const TOPE = 30;

/**
 * «Me toca ahora» del inicio (etapa 3): los trabajos abiertos que hoy están a cargo de quien entra
 * (responsable del recorrido = yo), sin los suspendidos ni los que esperan revisión, lo atrasado primero. Sólo con «Ver» en
 * Proyectos y el módulo encendido. Vacío o con error, null: el inicio nunca se rompe por esto.
 */
export async function meTocaDelInicio(user: { id: number }, workspaceId: string, ahora: Date): Promise<MeToca[] | null> {
  try {
    const acceso = await resolverAcceso(user.id, workspaceId);
    if (!puede(acceso, "ver", PROJECTS_MODULE_KEY)) return null;
    if (!(await isModuleEnabledForWorkspace(workspaceId, PROJECTS_MODULE_KEY))) return null;
    const recorridos = await prisma.fotofficeJourney.findMany({
      where: { workspaceId, subjectType: "PROYECTO", closedAt: null, ownerUserId: user.id },
      select: { subjectId: true, stageId: true, stageDueAt: true },
      orderBy: [{ stageDueAt: { sort: "asc", nulls: "last" } }],
      // Sin tope chico: los trabajos viejos de Alboom «para revisar» se descartan después y no deben tapar a los vigentes.
      take: 1000,
    });
    if (recorridos.length === 0) return null;
    const [proyectos, etapas] = await Promise.all([
      prisma.fotofficeProyecto.findMany({
        where: { workspaceId, id: { in: recorridos.map((r) => r.subjectId) }, suspendedAt: null, revisarDesde: null },
        select: { id: true, name: true, number: true },
      }),
      prisma.fotofficeStage.findMany({
        where: { id: { in: recorridos.map((r) => r.stageId).filter((s): s is string => !!s) } },
        select: { id: true, name: true },
      }),
    ]);
    const proyectoDe = new Map(proyectos.map((p) => [p.id, p]));
    const etapaDe = new Map(etapas.map((e) => [e.id, e.name]));
    const items: TrabajoAMiCargo[] = [];
    for (const r of recorridos) {
      const p = proyectoDe.get(r.subjectId);
      if (!p) continue;
      items.push({ id: p.id, nombre: p.name, numero: p.number ?? null, etapa: (r.stageId && etapaDe.get(r.stageId)) || null, vence: r.stageDueAt });
    }
    const r = ordenarMeToca(items, ahora).slice(0, TOPE);
    return r.length > 0 ? r : null;
  } catch (error) {
    const tipo = error instanceof Error ? error.name : typeof error;
    const codigo = (error as { code?: unknown } | null)?.code;
    console.error("[inicio] No se pudo cargar Me toca ahora", { tipo, ...(typeof codigo === "string" ? { codigo } : {}) });
    return null;
  }
}
