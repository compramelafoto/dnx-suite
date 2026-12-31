import "server-only";
import { prisma } from "@repo/db";
import { after } from "next/server";
import { escapeHtml } from "@/lib/communications/html";
import { sendTransactionalEmail, type OutboundEmail } from "@/lib/communications/send-email";
import { isModuleEnabledForWorkspace } from "@/lib/modules/gating";
import { correoValido } from "@/lib/plantillas/contexto";
import { hrefDeProyecto } from "@/lib/circuitos/sujetos/proyecto";
import { PROJECTS_MODULE_KEY } from "./acceso";
import { clasificarDelDia, textoResumenDelDia, textoTrabajoRecibido, type ItemDelDia, type TextoCorreo } from "./avisos-equipo-puro";

/**
 * Avisos al equipo de Proyectos (etapa 3, spec 2026-12-04): «Te pasaron un trabajo» cuando el
 * responsable de un trabajo cambia por algo que hizo una persona, y el resumen del día. Correos
 * internos con el remitente de FOTOFFICE. Nunca lanzan ni dejan datos personales en el registro.
 */

export type DepsAvisosEquipo = {
  enviar?: (m: OutboundEmail) => Promise<{ status: string }>;
  appOrigin?: string;
  moduloEncendido?: (workspaceId: string) => Promise<boolean>;
  ahora?: () => Date;
};

function registrarFalla(donde: string, error: unknown): void {
  const e = error as { name?: string; code?: string } | null;
  console.error(`[proyectos][avisos-equipo] ${donde} falló`, { error: e?.name ?? "desconocido", codigo: e?.code ?? null });
}

function nombreDe(u: { name?: string | null; email?: string | null } | null | undefined): string | null {
  return u?.name?.trim() || u?.email?.split("@")[0] || null;
}

function armarCorreo(t: TextoCorreo, enlace: { url: string; texto: string } | null): { html: string; text: string } {
  const lineas = ["Hola:", "", ...t.lineas];
  const html =
    lineas.map((l) => (l === "" ? "<br>" : `<p>${escapeHtml(l)}</p>`)).join("") +
    (enlace ? `<p><a href="${escapeHtml(enlace.url)}">${escapeHtml(enlace.texto)}</a></p>` : "");
  return { html, text: [...lineas, ...(enlace ? ["", enlace.url] : [])].join("\n") };
}

function origenDe(deps: DepsAvisosEquipo): string {
  return (deps.appOrigin ?? (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "")).replace(/\/+$/, "");
}

/** Responsable actual del recorrido (para comparar antes y después de un cambio). */
export async function responsableDelRecorrido(workspaceId: string, journeyId: string): Promise<number | null> {
  try {
    const j = await prisma.fotofficeJourney.findFirst({ where: { id: journeyId, workspaceId }, select: { ownerUserId: true } });
    return j?.ownerUserId ?? null;
  } catch (e) {
    registrarFalla("responsableDelRecorrido", e);
    return null;
  }
}

/** El recorrido abierto de un proyecto (para los avances por fase). */
export async function recorridoDelProyecto(workspaceId: string, proyectoId: string): Promise<{ id: string; ownerUserId: number | null } | null> {
  try {
    return await prisma.fotofficeJourney.findFirst({
      where: { workspaceId, subjectType: "PROYECTO", subjectId: proyectoId, closedAt: null },
      select: { id: true, ownerUserId: true },
    });
  } catch (e) {
    registrarFalla("recorridoDelProyecto", e);
    return null;
  }
}

export type ResultadoAviso = "ENVIADO" | "NO_ENVIADO" | "SIN_CAMBIO" | "MISMA_PERSONA" | "NO_ES_PROYECTO" | "SIN_CORREO" | "APAGADO" | "ERROR";

/**
 * Si el trabajo cambió de manos (antes → ahora), le avisa a quien lo recibió. No avisa si se lo
 * pasó a sí misma, si el trabajo se cerró o si no es un proyecto (Consultas tiene sus avisos).
 */
export async function avisarTrabajoRecibido(
  a: { workspaceId: string; journeyId: string; antes: number | null; actorUserId: number | null },
  deps: DepsAvisosEquipo = {},
): Promise<ResultadoAviso> {
  try {
    const j = await prisma.fotofficeJourney.findFirst({
      where: { id: a.journeyId, workspaceId: a.workspaceId },
      select: { ownerUserId: true, subjectType: true, subjectId: true, stageId: true, stageDueAt: true, closedAt: true },
    });
    if (!j || j.subjectType !== "PROYECTO") return "NO_ES_PROYECTO";
    const para = j.ownerUserId;
    if (para === null || para === a.antes || j.closedAt !== null) return "SIN_CAMBIO";
    if (para === a.actorUserId) return "MISMA_PERSONA";
    const encendido = await (deps.moduloEncendido ?? ((ws: string) => isModuleEnabledForWorkspace(ws, PROJECTS_MODULE_KEY)))(a.workspaceId);
    if (!encendido) return "APAGADO";
    const [miembro, usuario, proyecto, etapa, actor] = await Promise.all([
      prisma.workspaceMembership.findFirst({ where: { workspaceId: a.workspaceId, userId: para }, select: { id: true } }),
      prisma.user.findUnique({ where: { id: para }, select: { email: true } }),
      prisma.fotofficeProyecto.findFirst({ where: { workspaceId: a.workspaceId, id: j.subjectId }, select: { id: true, name: true, number: true, clientId: true } }),
      j.stageId ? prisma.fotofficeStage.findFirst({ where: { id: j.stageId }, select: { name: true } }) : null,
      a.actorUserId !== null ? prisma.user.findUnique({ where: { id: a.actorUserId }, select: { name: true, email: true } }) : null,
    ]);
    if (!miembro || !proyecto) return "SIN_CAMBIO";
    if (!correoValido(usuario?.email)) return "SIN_CORREO";
    const cliente = proyecto.clientId
      ? await prisma.client.findFirst({ where: { workspaceId: a.workspaceId, id: proyecto.clientId }, select: { firstName: true, lastName: true, businessName: true } })
      : null;
    const t = textoTrabajoRecibido({
      proyecto: proyecto.name,
      numero: proyecto.number ?? null,
      cliente: cliente ? cliente.businessName?.trim() || [cliente.firstName, cliente.lastName].filter(Boolean).join(" ").trim() || null : null,
      etapa: etapa?.name ?? "—",
      vence: j.stageDueAt,
      quien: nombreDe(actor),
    });
    const origen = origenDe(deps);
    const correo = armarCorreo(t, origen ? { url: `${origen}${hrefDeProyecto(proyecto.id)}`, texto: "Abrir el trabajo" } : null);
    const enviar = deps.enviar ?? ((m: OutboundEmail) => sendTransactionalEmail(m));
    const r = await enviar({ to: usuario!.email!, subject: t.asunto, html: correo.html, text: correo.text });
    return r.status === "SENT" ? "ENVIADO" : "NO_ENVIADO";
  } catch (e) {
    registrarFalla("avisarTrabajoRecibido", e);
    return "ERROR";
  }
}

const DIA_MS = 86_400_000;
/** Tope de filas por consulta del resumen (los más vencidos primero). */
const TOPE_FILAS = 5000;

/**
 * Resumen del día (cron de las 8 de Buenos Aires): a cada persona del equipo, sus trabajos
 * atrasados, de hoy y de mañana, y sus tareas de proyectos atrasadas o de hoy. Sólo si tiene algo,
 * con Proyectos encendido y sin los proyectos suspendidos ni los que esperan revisión (traídos de Alboom). Devuelve contadores.
 */
export async function enviarResumenesDelDia(deps: DepsAvisosEquipo = {}): Promise<{ personas: number; enviados: number; fallidos: number }> {
  const ahora = (deps.ahora ?? (() => new Date()))();
  // Fin de mañana en Buenos Aires (UTC−3 fijo): lo que vence después no entra.
  const hoyAr = new Date(ahora.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
  const finDeManana = new Date(Date.parse(`${hoyAr}T23:59:59.999-03:00`) + DIA_MS);
  const finDeHoy = new Date(Date.parse(`${hoyAr}T23:59:59.999-03:00`));

  const recorridos = await prisma.fotofficeJourney.findMany({
    where: { subjectType: "PROYECTO", closedAt: null, ownerUserId: { not: null }, stageDueAt: { not: null, lte: finDeManana } },
    select: { workspaceId: true, ownerUserId: true, subjectId: true, stageId: true, stageDueAt: true },
    orderBy: { stageDueAt: "asc" },
    take: TOPE_FILAS,
  });
  const tareas = await prisma.fotofficeTask.findMany({
    where: { subjectType: "PROYECTO", doneAt: null, noAplicaAt: null, assigneeUserId: { not: null }, dueAt: { not: null, lte: finDeHoy } },
    select: { id: true, workspaceId: true, assigneeUserId: true, subjectId: true, title: true, dueAt: true },
    orderBy: { dueAt: "asc" },
    take: TOPE_FILAS,
  });
  if (recorridos.length === TOPE_FILAS || tareas.length === TOPE_FILAS) {
    console.warn("[proyectos][avisos-equipo] el resumen del día llegó al tope de filas", { codigo: "TOPE_RESUMEN" });
  }
  // Las tareas de un trabajo ya cerrado (entregado o perdido) no son para hoy.
  const conTareas = [...new Set(tareas.map((t) => t.subjectId))];
  const abiertos = conTareas.length
    ? await prisma.fotofficeJourney.findMany({ where: { subjectType: "PROYECTO", closedAt: null, subjectId: { in: conTareas } }, select: { subjectId: true } })
    : [];
  const vivos = new Set(abiertos.map((a) => a.subjectId));
  const proyectoIds = [...new Set([...recorridos.map((r) => r.subjectId), ...tareas.map((t) => t.subjectId)])];
  const proyectos = proyectoIds.length
    ? await prisma.fotofficeProyecto.findMany({ where: { id: { in: proyectoIds } }, select: { id: true, workspaceId: true, name: true, suspendedAt: true, revisarDesde: true } })
    : [];
  const proyectoDe = new Map(proyectos.map((p) => [p.id, p]));
  const etapaIds = [...new Set(recorridos.map((r) => r.stageId).filter((s): s is string => !!s))];
  const etapas = etapaIds.length ? await prisma.fotofficeStage.findMany({ where: { id: { in: etapaIds } }, select: { id: true, name: true } }) : [];
  const etapaDe = new Map(etapas.map((e) => [e.id, e.name]));

  type Bolsa = { workspaceId: string; userId: number; trabajos: ItemDelDia[]; tareas: ItemDelDia[] };
  const bolsas = new Map<string, Bolsa>();
  const bolsa = (workspaceId: string, userId: number) => {
    const k = `${workspaceId}:${userId}`;
    let b = bolsas.get(k);
    if (!b) bolsas.set(k, (b = { workspaceId, userId, trabajos: [], tareas: [] }));
    return b;
  };
  for (const r of recorridos) {
    const p = proyectoDe.get(r.subjectId);
    if (!p || p.workspaceId !== r.workspaceId || p.suspendedAt || p.revisarDesde) continue;
    bolsa(r.workspaceId, r.ownerUserId!).trabajos.push({ id: p.id, titulo: p.name, etapa: (r.stageId && etapaDe.get(r.stageId)) || null, vence: r.stageDueAt });
  }
  for (const t of tareas) {
    const p = proyectoDe.get(t.subjectId);
    if (!p || p.workspaceId !== t.workspaceId || p.suspendedAt || p.revisarDesde || !vivos.has(t.subjectId)) continue;
    bolsa(t.workspaceId, t.assigneeUserId!).tareas.push({ id: t.id, titulo: `${t.title} · ${p.name}`, etapa: null, vence: t.dueAt });
  }

  const encendido = deps.moduloEncendido ?? ((ws: string) => isModuleEnabledForWorkspace(ws, PROJECTS_MODULE_KEY));
  const estado = new Map<string, boolean>();
  const enviar = deps.enviar ?? ((m: OutboundEmail) => sendTransactionalEmail(m));
  const origen = origenDe(deps);
  let enviados = 0;
  let fallidos = 0;
  for (const b of bolsas.values()) {
    try {
      if (!estado.has(b.workspaceId)) estado.set(b.workspaceId, await encendido(b.workspaceId));
      if (!estado.get(b.workspaceId)) continue;
      const deTareas = clasificarDelDia(b.tareas, ahora);
      const t = textoResumenDelDia({ trabajos: clasificarDelDia(b.trabajos, ahora), tareas: { atrasadas: deTareas.atrasados, hoy: deTareas.hoy } }, ahora);
      if (!t) continue;
      const [miembro, usuario] = await Promise.all([
        prisma.workspaceMembership.findFirst({ where: { workspaceId: b.workspaceId, userId: b.userId }, select: { id: true } }),
        prisma.user.findUnique({ where: { id: b.userId }, select: { email: true } }),
      ]);
      if (!miembro || !correoValido(usuario?.email)) continue;
      const correo = armarCorreo(t, origen ? { url: `${origen}/dashboard`, texto: "Ver mi día en FOTOFFICE" } : null);
      const r = await enviar({ to: usuario!.email!, subject: t.asunto, html: correo.html, text: correo.text });
      if (r.status === "SENT") enviados++;
      else fallidos++;
    } catch (e) {
      fallidos++;
      registrarFalla("enviarResumenesDelDia", e);
    }
  }
  return { personas: bolsas.size, enviados, fallidos };
}

/**
 * Después de responder, avisa al nuevo responsable de un trabajo que avanzó solo (llegó del
 * laboratorio, archivos subidos…). Recibe lo que devolvió `moverAFase`.
 */
export function avisarDespuesDeAvanzar(
  ctx: { workspaceId: string; userId: number | null },
  r: { ok: boolean; movido?: boolean; journeyId?: string; antes?: number | null },
): void {
  if (!r.ok || !r.movido || !r.journeyId) return;
  const datos = { workspaceId: ctx.workspaceId, journeyId: r.journeyId, antes: r.antes ?? null, actorUserId: ctx.userId };
  after(() => avisarTrabajoRecibido(datos).then(() => undefined));
}
