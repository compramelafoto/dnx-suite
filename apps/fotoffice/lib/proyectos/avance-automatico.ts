import "server-only";
import { prisma } from "@repo/db";
import { notificarEvento } from "@/lib/circuitos/eventos";
import type { EventoDeTrabajo } from "@/lib/circuitos/constantes";
import { avisarTrabajoRecibido, type DepsAvisosEquipo } from "./avisos-equipo";
import { trabajosQueEsperanLaSeleccion } from "./seleccion-para";

/**
 * Etapa 4 de Proyectos: los hechos que FOTOFFICE ya conoce mueven los trabajos solos, con las reglas
 * por etapa del circuito («Avanza sola a esta etapa cuando…», `FotofficeStageRule`). El motor
 * (`notificarEvento`) mueve sólo hacia adelante y no repite el mismo hecho con la misma referencia.
 * Acá se decide a QUÉ trabajos les llega cada hecho y se manda el «Te toca» al que lo recibe.
 *
 * Nada de esto lanza: se llama con `after()` desde acciones que ya respondieron (o desde el cron).
 */

/** Los trabajos suspendidos y los «para revisar» (viejos de Alboom) no se mueven solos. */
async function trabajosQueSeMueven(workspaceId: string, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const filas = await prisma.fotofficeProyecto.findMany({
    where: { workspaceId, id: { in: ids }, suspendedAt: null, revisarDesde: null },
    select: { id: true },
  });
  const vivos = new Set(filas.map((f) => f.id));
  return ids.filter((id) => vivos.has(id));
}

/** Nota del paso que deja un trabajo «para revisar» que volvió solo al tablero. */
export const NOTA_DESPERTAR = "Volvió al tablero desde «Para revisar»: hubo actividad en su galería.";

/**
 * Un trabajo «para revisar» (viejo de Alboom) que recibe actividad real de galería —se publicó, el
 * cliente eligió o decidió sobre el álbum— ya no es ruido: está vivo. Sale de la bandeja como si
 * alguien hubiera elegido «Sigue pendiente» (el plazo de la etapa se cuenta desde hoy) y queda un paso
 * en su historial. Los suspendidos se quedan como están. Devuelve los que despertó.
 */
export async function despertarTrabajos(workspaceId: string, ids: string[], ahora: Date = new Date()): Promise<string[]> {
  if (ids.length === 0) return [];
  const dormidos = await prisma.fotofficeProyecto.findMany({
    where: { workspaceId, id: { in: [...new Set(ids)] }, revisarDesde: { not: null }, suspendedAt: null },
    select: { id: true },
  });
  const despiertos: string[] = [];
  for (const { id } of dormidos) {
    await prisma.$transaction(async (tx) => {
      const r = await tx.fotofficeProyecto.updateMany({ where: { workspaceId, id, revisarDesde: { not: null } }, data: { revisarDesde: null } });
      if (r.count !== 1) return;
      const j = await tx.fotofficeJourney.findFirst({
        where: { workspaceId, subjectType: "PROYECTO", subjectId: id, closedAt: null, stageId: { not: null } },
        select: { id: true, stageId: true, stage: { select: { days: true } } },
      });
      if (j) {
        const dias = j.stage?.days ?? 0;
        await tx.fotofficeJourney.update({
          where: { id: j.id },
          data: { enteredStageAt: ahora, stageDueAt: dias > 0 ? new Date(ahora.getTime() + dias * 86_400_000) : null },
        });
        await tx.fotofficeJourneyStep.create({
          data: { journeyId: j.id, fromStageId: j.stageId, toStageId: j.stageId, note: NOTA_DESPERTAR, actorUserId: null, actorLabel: "Sistema", createdAt: ahora },
        });
      }
      despiertos.push(id);
    });
  }
  return despiertos;
}

/**
 * Le avisa `evento` a cada trabajo y devuelve los que se movieron. Con `avisar`, al nuevo responsable
 * de cada trabajo movido le llega el «Te toca» (no en el cron, que mueve muchos: lo cubre el resumen).
 */
export async function avanzarTrabajos(
  workspaceId: string,
  proyectoIds: string[],
  evento: EventoDeTrabajo,
  sourceRef: string,
  opciones: { avisar: boolean; deps?: DepsAvisosEquipo },
): Promise<{ movidos: string[] }> {
  const movidos: string[] = [];
  try {
    for (const id of await trabajosQueSeMueven(workspaceId, [...new Set(proyectoIds)])) {
      const antes = await prisma.fotofficeJourney.findFirst({
        where: { workspaceId, subjectType: "PROYECTO", subjectId: id, closedAt: null },
        select: { id: true, ownerUserId: true },
      });
      if (!antes) continue;
      const r = await notificarEvento(workspaceId, { tipo: "PROYECTO", id }, evento, sourceRef);
      if (!r.movido) continue;
      movidos.push(id);
      if (opciones.avisar) {
        await avisarTrabajoRecibido({ workspaceId, journeyId: antes.id, antes: antes.ownerUserId, actorUserId: null }, opciones.deps);
      }
    }
  } catch (e) {
    console.error("[proyectos] avance automático falló", { evento, codigo: (e as { code?: unknown } | null)?.code ?? "desconocido" });
  }
  return { movidos };
}

/**
 * Un hecho de una galería (publicada, selección enviada, álbum aprobado o con cambios): llega al
 * trabajo dueño de la galería. La selección del cliente llega además al trabajo del mismo pedido que
 * la espera (el fotolibro de esa galería, ver `fotolibrosDeLaSeleccion`); los demás hechos no, para que publicar la galería de la
 * cobertura no mueva la prueba del fotolibro.
 */
export async function avanzarPorGaleria(
  workspaceId: string,
  galeriaId: string,
  evento: Extract<EventoDeTrabajo, "GALERIA_PUBLICADA" | "SELECCION_ENVIADA" | "ALBUM_APROBADO" | "ALBUM_CAMBIOS">,
  sourceRef: string,
  deps?: DepsAvisosEquipo,
): Promise<{ movidos: string[] }> {
  try {
    const g = await prisma.fotofficeGaleria.findFirst({
      where: { id: galeriaId, workspaceId },
      select: { proyectoId: true, name: true },
    });
    if (!g) return { movidos: [] };
    const ids = [g.proyectoId];
    if (evento === "SELECCION_ENVIADA") ids.push(...(await fotolibrosDeLaSeleccion(workspaceId, g.proyectoId, g.name)));
    // Un trabajo viejo «para revisar» con actividad real en su galería vuelve al tablero (y avanza).
    await despertarTrabajos(workspaceId, ids);
    return await avanzarTrabajos(workspaceId, ids, evento, sourceRef, { avisar: true, deps });
  } catch (e) {
    console.error("[proyectos] avance por galería falló", { evento, codigo: (e as { code?: unknown } | null)?.code ?? "desconocido" });
    return { movidos: [] };
  }
}

/**
 * Los otros trabajos del pedido que esperan la selección de esta galería: los que tienen la regla
 * «El cliente envió su selección» en su circuito. Si hay más de uno (el fotolibro de la sesión y el
 * de la fiesta), sólo el que corresponde a la galería (`trabajosQueEsperanLaSeleccion`).
 */
async function fotolibrosDeLaSeleccion(workspaceId: string, duenoId: string, nombreGaleria: string): Promise<string[]> {
  const dueno = await prisma.fotofficeProyecto.findFirst({ where: { id: duenoId, workspaceId }, select: { pedidoId: true, name: true } });
  if (!dueno?.pedidoId) return [];
  const hermanos = await prisma.fotofficeProyecto.findMany({
    where: { workspaceId, pedidoId: dueno.pedidoId, id: { not: duenoId } },
    select: { id: true, name: true, circuitId: true },
    orderBy: { createdAt: "asc" },
    take: 20,
  });
  if (hermanos.length === 0) return [];
  const reglas = await prisma.fotofficeStageRule.findMany({ where: { event: "SELECCION_ENVIADA" }, select: { stageId: true } });
  const etapas = reglas.length
    ? await prisma.fotofficeStage.findMany({
        where: { id: { in: reglas.map((r) => r.stageId) }, archivedAt: null, circuitId: { in: [...new Set(hermanos.map((h) => h.circuitId))] } },
        select: { circuitId: true },
      })
    : [];
  const escuchan = new Set(etapas.map((e) => e.circuitId));
  const candidatos = hermanos.filter((h) => escuchan.has(h.circuitId)).map((h) => ({ id: h.id, nombre: h.name }));
  return trabajosQueEsperanLaSeleccion({ nombre: nombreGaleria, trabajoDueno: dueno.name }, candidatos);
}

/** Tope de trabajos que revisa el cron en una corrida. */
export const TOPE_EVENTOS_REALIZADOS = 300;

/**
 * Cron de la mañana: los trabajos cuyo día de evento ya pasó reciben «Pasó el día del evento». Sólo
 * mira los circuitos que tienen esa regla y los trabajos que todavía no llegaron a esa etapa, así que
 * con todo al día no mueve nada. No manda un correo por trabajo (el resumen de las 8 corre después).
 */
export async function avanzarEventosRealizados(ahora: Date = new Date(), deps?: DepsAvisosEquipo): Promise<{ revisados: number; movidos: number }> {
  try {
    const hoyAr = new Date(ahora.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
    const reglas = await prisma.fotofficeStageRule.findMany({ where: { event: "EVENTO_REALIZADO" }, select: { stageId: true } });
    if (reglas.length === 0) return { revisados: 0, movidos: 0 };
    const conRegla = await prisma.fotofficeStage.findMany({
      where: { id: { in: reglas.map((r) => r.stageId) }, archivedAt: null },
      select: { circuitId: true, order: true },
    });
    // Por circuito, la etapa más avanzada con la regla: un trabajo que ya está ahí o después no se mira.
    const hasta = new Map<string, number>();
    for (const e of conRegla) hasta.set(e.circuitId, Math.max(hasta.get(e.circuitId) ?? -1, e.order));
    if (hasta.size === 0) return { revisados: 0, movidos: 0 };

    const recorridos = await prisma.fotofficeJourney.findMany({
      where: { subjectType: "PROYECTO", closedAt: null, circuitId: { in: [...hasta.keys()] }, stageId: { not: null } },
      select: { id: true, circuitId: true, subjectId: true, stageId: true },
    });
    // Los que ya recibieron el hecho (frenados por tareas obligatorias o vueltos atrás a mano) no ocupan el tope.
    const yaAvisados = await prisma.fotofficeProcessedEvent.findMany({
      where: { event: "EVENTO_REALIZADO", journeyId: { in: recorridos.map((j) => j.id) } },
      select: { journeyId: true },
    });
    const avisados = new Set(yaAvisados.map((p) => p.journeyId));
    const etapas = await prisma.fotofficeStage.findMany({ where: { circuitId: { in: [...hasta.keys()] } }, select: { id: true, order: true } });
    const ordenDe = new Map(etapas.map((e) => [e.id, e.order]));
    const pendientes = recorridos.filter((j) => !avisados.has(j.id) && j.stageId !== null && (ordenDe.get(j.stageId) ?? Infinity) < (hasta.get(j.circuitId) ?? -1));
    if (pendientes.length === 0) return { revisados: 0, movidos: 0 };

    const proyectos = await prisma.fotofficeProyecto.findMany({
      where: { id: { in: pendientes.map((j) => j.subjectId) }, eventDate: { lt: new Date(`${hoyAr}T00:00:00.000Z`) }, suspendedAt: null, revisarDesde: null },
      select: { id: true, workspaceId: true },
      orderBy: { eventDate: "asc" },
      take: TOPE_EVENTOS_REALIZADOS,
    });
    let movidos = 0;
    for (const p of proyectos) {
      const r = await avanzarTrabajos(p.workspaceId, [p.id], "EVENTO_REALIZADO", p.id, { avisar: false, deps });
      movidos += r.movidos.length;
    }
    return { revisados: proyectos.length, movidos };
  } catch (e) {
    console.error("[proyectos] avance por evento realizado falló", { codigo: (e as { code?: unknown } | null)?.code ?? "desconocido" });
    return { revisados: 0, movidos: 0 };
  }
}

export const HECHOS_DE_FLUX = ["BACKUP_TERMINADO", "FOTOS_SUBIDAS"] as const;
export type HechoDeFlux = (typeof HECHOS_DE_FLUX)[number];

export function esHechoDeFlux(v: unknown): v is HechoDeFlux {
  return typeof v === "string" && (HECHOS_DE_FLUX as readonly string[]).includes(v);
}

/**
 * DNX FLUX avisa que terminó un paso de un trabajo de su estudio. El mismo hecho sobre el mismo
 * trabajo mueve una sola vez (DNX FLUX puede reintentar sin miedo).
 */
export async function avanzarPorFlux(
  workspaceId: string,
  proyectoId: unknown,
  hecho: unknown,
  deps?: DepsAvisosEquipo,
): Promise<{ ok: true; movido: boolean } | { ok: false; error: string; status: number }> {
  if (!esHechoDeFlux(hecho)) return { ok: false, error: "Ese aviso no existe.", status: 400 };
  if (typeof proyectoId !== "string" || proyectoId.length === 0 || proyectoId.length > 64) return { ok: false, error: "Falta el proyecto.", status: 400 };
  const existe = await prisma.fotofficeProyecto.findFirst({ where: { id: proyectoId, workspaceId }, select: { id: true } });
  if (!existe) return { ok: false, error: "Ese proyecto no existe.", status: 404 };
  const r = await avanzarTrabajos(workspaceId, [proyectoId], hecho, `flux:${proyectoId}`, { avisar: true, deps });
  return { ok: true, movido: r.movidos.length > 0 };
}
