import "server-only";
import { prisma } from "@repo/db";
import { loadWorkspaceSender } from "@/lib/communications/load-workspace-sender";
import { sendTransactionalEmail } from "@/lib/communications/send-email";
import { hoyArgentina } from "@/lib/equipo/fechas";
import { correoParaAgendar } from "./correo-agendar";
import { datosDelTrabajo, enlaceDeTurnosDelTrabajo } from "./trabajo";

/**
 * El correo automático con el enlace para agendar la sesión (corre con «Mi día», cada 15 minutos).
 *
 * A quién: los trabajos abiertos cuyo circuito tiene tareas «desde la cita», que nacieron desde
 * `ENLACES_DESDE` (los viejos no reciben nada), sin cita activa, con correo del cliente y con el tope
 * todavía por delante. Primero el enlace; a los `DIAS_RECORDATORIO` días sin agendar, un recordatorio.
 * Cada envío queda como hecho del recorrido (`FotofficeProcessedEvent`, único): se marca ANTES de
 * mandar, así dos corridas no lo duplican, y si el correo no sale se borra la marca y se reintenta.
 * Nunca loguea datos personales.
 */

export const ENLACES_DESDE = new Date("2026-12-24T03:00:00.000Z"); // 24/12/2026 00:00 de Argentina
export const DIAS_RECORDATORIO = 5;
export const HECHO_ENLACE = "ENLACE_AGENDAR_ENVIADO";
export const HECHO_RECORDATORIO = "ENLACE_AGENDAR_RECORDADO";
const POR_CORRIDA = 25;

export type Mandar = typeof sendTransactionalEmail;

export async function enviarEnlacesParaAgendar(workspaceId: string, ahora: Date, mandar: Mandar = sendTransactionalEmail): Promise<{ enviados: number; fallidos: number }> {
  const etapas = await prisma.fotofficeStage.findMany({
    where: { archivedAt: null, circuit: { workspaceId, kind: "TRABAJO" } },
    select: { id: true, circuitId: true },
  });
  const modelos = etapas.length
    ? await prisma.fotofficeStageTaskTemplate.findMany({ where: { ancla: "CITA", stageId: { in: etapas.map((e) => e.id) } }, select: { stageId: true } })
    : [];
  const circuitoDe = new Map(etapas.map((e) => [e.id, e.circuitId as string]));
  const circuitos = [...new Set(modelos.map((m) => circuitoDe.get(m.stageId as string)!))];
  if (circuitos.length === 0) return { enviados: 0, fallidos: 0 };

  const recorridos = await prisma.fotofficeJourney.findMany({
    where: { workspaceId, kind: "TRABAJO", subjectType: "PROYECTO", circuitId: { in: circuitos }, closedAt: null, createdAt: { gte: ENLACES_DESDE } },
    select: { id: true, subjectId: true },
    orderBy: { createdAt: "asc" },
  });
  if (recorridos.length === 0) return { enviados: 0, fallidos: 0 };
  const hechos = await prisma.fotofficeProcessedEvent.findMany({
    where: { journeyId: { in: recorridos.map((j) => j.id) }, event: { in: [HECHO_ENLACE, HECHO_RECORDATORIO] } },
    select: { journeyId: true, event: true, createdAt: true },
  });
  const enviadoEn = new Map(hechos.filter((h) => h.event === HECHO_ENLACE).map((h) => [h.journeyId, h.createdAt as Date]));
  const recordado = new Set(hechos.filter((h) => h.event === HECHO_RECORDATORIO).map((h) => h.journeyId));
  const limiteRecordatorio = ahora.getTime() - DIAS_RECORDATORIO * 86_400_000;

  const pendientes = recorridos
    .map((j) => {
      const enviado = enviadoEn.get(j.id);
      if (!enviado) return { j, hecho: HECHO_ENLACE, recordatorio: false };
      if (!recordado.has(j.id) && enviado.getTime() <= limiteRecordatorio) return { j, hecho: HECHO_RECORDATORIO, recordatorio: true };
      return null;
    })
    .filter((x): x is { j: { id: string; subjectId: string }; hecho: string; recordatorio: boolean } => x !== null)
    .slice(0, POR_CORRIDA);
  if (pendientes.length === 0) return { enviados: 0, fallidos: 0 };

  const [branding, sender] = await Promise.all([
    prisma.fotofficeWorkspaceBranding.findUnique({ where: { workspaceId }, select: { commercialName: true, whatsapp: true, phone: true, logoUrl: true } }),
    loadWorkspaceSender(workspaceId),
  ]);
  const workspace = branding?.commercialName?.trim() ? null : await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { name: true } });
  const estudio = branding?.commercialName?.trim() || (workspace?.name as string | undefined) || "el estudio";
  const contacto = branding?.whatsapp ? `WhatsApp ${branding.whatsapp}` : branding?.phone ? `teléfono ${branding.phone}` : null;
  const hoy = hoyArgentina(ahora);

  const total = { enviados: 0, fallidos: 0 };
  for (const { j, hecho, recordatorio } of pendientes) {
    try {
      const proyecto = await prisma.fotofficeProyecto.findFirst({
        where: { id: j.subjectId, workspaceId, suspendedAt: null, revisarDesde: null },
        select: { id: true, clientId: true },
      });
      const cliente = proyecto ? await prisma.client.findFirst({ where: { id: proyecto.clientId as string }, select: { firstName: true, businessName: true, email: true } }) : null;
      const email = (cliente?.email as string | null | undefined)?.trim();
      if (!proyecto || !cliente || !email) continue;
      const trabajo = await datosDelTrabajo(prisma, workspaceId, proyecto.id as string);
      if (!trabajo || trabajo.citaActiva || (trabajo.tope !== null && trabajo.tope < hoy)) continue;
      const url = await enlaceDeTurnosDelTrabajo(workspaceId, proyecto.id as string);
      if (!url) continue;

      // Marca primero (única por recorrido): si otra corrida ya la puso, no se manda de nuevo.
      const marca = await prisma.fotofficeProcessedEvent.createMany({ data: [{ journeyId: j.id, event: hecho, sourceRef: "correo" }], skipDuplicates: true });
      if (marca.count === 0) continue;
      const nombre = (cliente.firstName as string | null)?.trim() || (cliente.businessName as string | null)?.trim() || "";
      const correo = correoParaAgendar({ estudio, nombre, url, tope: trabajo.tope, recordatorio, contacto, logoUrl: (branding?.logoUrl as string | null | undefined) ?? null });
      const r = await mandar({ to: email, ...correo, sender, idempotencyKey: `agendar-sesion:${j.id}:${hecho}` });
      if (r.status === "SENT") {
        total.enviados++;
      } else {
        total.fallidos++;
        await prisma.fotofficeProcessedEvent.deleteMany({ where: { journeyId: j.id, event: hecho, sourceRef: "correo" } });
        console.error("[turnos][enlace-agendar] no salió", { status: r.status });
      }
    } catch (e) {
      total.fallidos++;
      console.error("[turnos][enlace-agendar] falló", { error: e instanceof Error ? e.name : "desconocido" });
    }
  }
  return total;
}
