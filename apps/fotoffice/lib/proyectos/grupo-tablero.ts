import "server-only";
import { prisma } from "@repo/db";
import { nombreDeContacto } from "@/lib/pedidos/nombre-contacto";
import type { CtxProyectos } from "./acceso";
import { urgenciaDeEntrega } from "./en-curso-puro";
import { FASE_FINAL, GRUPOS, faseConFechaDeEvento, faseDeVista, grupoDe, type Grupo, type TarjetaGrupo } from "./grupos-puro";

export type { TarjetaGrupo };

/**
 * Tableros de Eventos y de Diseño y redes: los trabajos abiertos de los flujos del grupo (y los
 * terminados en los últimos 7 días), cada uno en la columna de su fase de vista. Muestra la etapa
 * real y el avance («paso 3 de 7») porque cada flujo tiene sus propias etapas.
 */


const DIAS_TERMINADOS = 7;
const TOPE = 800;
const FMT_AR = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });

function ymd(d: Date | null): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

function ymdAr(d: Date | null): string | null {
  return d ? FMT_AR.format(d) : null;
}

export async function cargarTableroDeGrupo(ctx: CtxProyectos, grupo: Grupo, ahora: Date, hoy: string): Promise<TarjetaGrupo[]> {
  const desde = new Date(ahora.getTime() - DIAS_TERMINADOS * 86_400_000);
  const journeys = await prisma.fotofficeJourney.findMany({
    where: {
      workspaceId: ctx.workspaceId,
      subjectType: "PROYECTO",
      circuit: { grupo },
      OR: [{ stageId: { not: null } }, { outcome: "TERMINADO", closedAt: { gte: desde } }],
    },
    select: { id: true, subjectId: true, circuitId: true, stageId: true, enteredStageAt: true, stageDueAt: true, closedAt: true },
    orderBy: { enteredStageAt: "desc" },
    take: TOPE,
  });
  if (journeys.length === 0) return [];
  const circuitIds = [...new Set(journeys.map((j) => j.circuitId))];
  const [proyectos, circuitos, etapas] = await Promise.all([
    prisma.fotofficeProyecto.findMany({
      where: { workspaceId: ctx.workspaceId, id: { in: journeys.map((j) => j.subjectId) }, suspendedAt: null, revisarDesde: null },
      select: {
        id: true,
        number: true,
        name: true,
        eventDate: true,
        entregaPrometida: true,
        finalDueDate: true,
        ownerUserId: true,
        client: { select: { id: true, firstName: true, lastName: true, businessName: true } },
      },
    }),
    prisma.fotofficeCircuit.findMany({ where: { workspaceId: ctx.workspaceId, id: { in: circuitIds } }, select: { id: true, name: true } }),
    prisma.fotofficeStage.findMany({
      where: { circuitId: { in: circuitIds }, archivedAt: null },
      orderBy: { order: "asc" },
      select: { id: true, circuitId: true, name: true, color: true, order: true, fase: true },
    }),
  ]);
  const usuarios = await prisma.user.findMany({
    where: { id: { in: [...new Set(proyectos.map((p) => p.ownerUserId).filter((x): x is number => x !== null))] } },
    select: { id: true, name: true, email: true },
  });
  const nombreUsuario = new Map(usuarios.map((u) => [u.id, u.name || u.email]));
  const proyectoDe = new Map(proyectos.map((p) => [p.id, p]));
  const circuitoDe = new Map(circuitos.map((c) => [c.id, c.name]));
  const etapasDe = new Map<string, typeof etapas>();
  for (const e of etapas) etapasDe.set(e.circuitId, [...(etapasDe.get(e.circuitId) ?? []), e]);

  const out: TarjetaGrupo[] = [];
  for (const j of journeys) {
    const p = proyectoDe.get(j.subjectId);
    if (!p) continue;
    const lista = etapasDe.get(j.circuitId) ?? [];
    const i = lista.findIndex((e) => e.id === j.stageId);
    const actual = i >= 0 ? lista[i]! : null;
    const cerrado = j.stageId === null;
    const fase = cerrado || !actual ? FASE_FINAL[grupo] : faseConFechaDeEvento(grupo, faseDeVista(grupo, actual, i === lista.length - 1), ymd(p.eventDate), hoy);
    const siguiente = i >= 0 && i < lista.length - 1 ? lista[i + 1]! : null;
    const vence = cerrado ? null : (ymdAr(j.stageDueAt) ?? ymd(p.entregaPrometida) ?? ymd(p.finalDueDate));
    out.push({
      proyectoId: p.id,
      journeyId: j.id,
      numero: p.number,
      nombre: p.name,
      cliente: nombreDeContacto(p.client),
      clientId: p.client?.id ?? null,
      recorrido: { id: j.circuitId, nombre: circuitoDe.get(j.circuitId) ?? "Flujo" },
      etapa: actual ? { id: actual.id, nombre: actual.name } : null,
      siguiente: siguiente ? { id: siguiente.id, nombre: siguiente.name } : null,
      paso: cerrado ? lista.length : i + 1,
      pasos: lista.length,
      fase,
      evento: ymd(p.eventDate),
      vence,
      urgencia: cerrado ? "OK" : urgenciaDeEntrega(vence, hoy),
      responsable: p.ownerUserId !== null ? (nombreUsuario.get(p.ownerUserId) ?? null) : null,
      enteredStageAt: j.enteredStageAt.toISOString(),
      cerrado,
    });
  }
  return out;
}

export type ConteoGrupo = { abiertos: number; vencidos: number };

/**
 * Contadores de las pestañas: trabajos abiertos de cada grupo (sin suspendidos ni «Para revisar»)
 * y cuántos tienen la etapa vencida; más el total de la bandeja «Para revisar».
 */
export async function contarPorGrupo(workspaceId: string, ahora: Date): Promise<{ grupos: Record<Grupo, ConteoGrupo>; revisar: number }> {
  const [abiertos, revisar] = await Promise.all([
    prisma.fotofficeJourney.findMany({
      where: { workspaceId, subjectType: "PROYECTO", stageId: { not: null } },
      select: { subjectId: true, stageDueAt: true, circuit: { select: { grupo: true } } },
      take: 5000,
    }),
    prisma.fotofficeProyecto.count({ where: { workspaceId, revisarDesde: { not: null } } }),
  ]);
  const vivos = new Set(
    (
      await prisma.fotofficeProyecto.findMany({
        where: { workspaceId, id: { in: abiertos.map((a) => a.subjectId) }, suspendedAt: null, revisarDesde: null },
        select: { id: true },
      })
    ).map((p) => p.id),
  );
  const grupos = Object.fromEntries(GRUPOS.map((g) => [g, { abiertos: 0, vencidos: 0 }])) as Record<Grupo, ConteoGrupo>;
  for (const a of abiertos) {
    if (!vivos.has(a.subjectId)) continue;
    const g = grupos[grupoDe(a.circuit.grupo)];
    g.abiertos += 1;
    if (a.stageDueAt && a.stageDueAt < ahora) g.vencidos += 1;
  }
  return { grupos, revisar };
}
