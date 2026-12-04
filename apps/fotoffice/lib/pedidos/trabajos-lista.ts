import "server-only";
import { prisma } from "@repo/db";
import { puedeEnContexto } from "@/lib/access/policy";
import { PROJECTS_MODULE_KEY } from "@/lib/proyectos/acceso";
import { proyectosEncendidos } from "@/lib/proyectos/crear";
import type { TrabajosDelPedido } from "./que-falta";

/**
 * Los proyectos de los pedidos de una página de la lista, en una sola tanda: los abiertos con su
 * etapa (y si están suspendidos) y cuántos están cerrados. Acotado al workspace de la sesión.
 *
 * null = no se pueden mirar (sin «Ver» en Proyectos o el módulo apagado): «Qué falta» usa sólo el dinero.
 */
/** Sirve con el contexto de la lista o con el de la ficha: sólo usa el workspace y el acceso. */
export async function trabajosDePedidos(ctx: Parameters<typeof puedeEnContexto>[0] & { workspaceId: string }, pedidoIds: readonly string[]): Promise<Map<string, TrabajosDelPedido> | null> {
  if (!puedeEnContexto(ctx, "ver", PROJECTS_MODULE_KEY)) return null;
  const { workspaceId } = ctx;
  if (!(await proyectosEncendidos(workspaceId))) return null;
  const out = new Map<string, TrabajosDelPedido>();
  const ids = [...new Set(pedidoIds)];
  if (ids.length === 0) return out;

  const proyectos = await prisma.fotofficeProyecto.findMany({
    where: { workspaceId, pedidoId: { in: ids } },
    select: { id: true, pedidoId: true, suspendedAt: true },
  });
  if (proyectos.length === 0) return out;
  const recorridos = await prisma.fotofficeJourney.findMany({
    where: { workspaceId, subjectType: "PROYECTO", subjectId: { in: proyectos.map((p) => p.id) }, closedAt: null },
    select: { subjectId: true, stageId: true },
  });
  const etapaIds = [...new Set(recorridos.map((r) => r.stageId).filter((x): x is string => x !== null))];
  const etapas = etapaIds.length
    ? await prisma.fotofficeStage.findMany({ where: { id: { in: etapaIds }, circuit: { workspaceId } }, select: { id: true, name: true } })
    : [];
  const nombreEtapa = new Map(etapas.map((e) => [e.id as string, e.name as string]));
  const etapaAbierta = new Map(recorridos.map((r) => [r.subjectId as string, r.stageId as string | null]));

  for (const p of proyectos) {
    if (!p.pedidoId) continue;
    const t = out.get(p.pedidoId) ?? { abiertos: [], cerrados: 0 };
    if (etapaAbierta.has(p.id)) {
      const etapa = etapaAbierta.get(p.id);
      t.abiertos.push({ etapa: etapa ? (nombreEtapa.get(etapa) ?? null) : null, suspendido: p.suspendedAt !== null });
    } else {
      t.cerrados += 1;
    }
    out.set(p.pedidoId, t);
  }
  return out;
}
