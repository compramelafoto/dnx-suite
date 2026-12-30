import "server-only";
import { prisma } from "@repo/db";
import { waIdDe } from "../bandeja/telefono";
import { hrefDeConsulta } from "../circuitos/sujetos/captacion";
import { hrefDeProyecto } from "../circuitos/sujetos/proyecto";
import { nombreDeContacto } from "../pedidos/nombre-contacto";
import { fechaValida } from "../proyectos/fechas";
import { SERVICE_LEAD_EVENT_TYPE_LABELS } from "../service-leads/form-definitions";
import { diaYMinuto } from "../equipo/fechas";
import type { FichaTarea } from "./vista";

/**
 * Datos de los proyectos y consultas de las tareas de «Mi día»: el cliente, cómo contactarlo,
 * la fecha del evento, la entrega y el pedido. Una consulta por tipo, no una por tarea. Sólo
 * lee y sólo devuelve lo del espacio. La clave del mapa es `${tipo}:${id}`.
 */
export async function fichasDeSujetos(
  workspaceId: string,
  sujetos: readonly { subjectType: string; subjectId: string }[],
): Promise<Map<string, FichaTarea>> {
  const mapa = new Map<string, FichaTarea>();
  const idsDe = (tipo: string) => [...new Set(sujetos.filter((s) => s.subjectType === tipo).map((s) => s.subjectId))];

  const proyectos = idsDe("PROYECTO");
  if (proyectos.length > 0) {
    const filas = await prisma.fotofficeProyecto.findMany({
      where: { workspaceId, id: { in: proyectos } },
      select: {
        id: true,
        name: true,
        number: true,
        eventDate: true,
        finalDueDate: true,
        entregaPrometida: true,
        description: true,
        ownerUserId: true,
        clientId: true,
        pedidoId: true,
      },
    });
    const [clientes, pedidos, etapas, nombres] = await Promise.all([
      prisma.client.findMany({
        where: { workspaceId, id: { in: [...new Set(filas.map((f) => f.clientId))] } },
        select: { id: true, firstName: true, lastName: true, businessName: true, phone: true, email: true },
      }),
      prisma.fotofficePedido.findMany({
        where: { workspaceId, id: { in: [...new Set(filas.flatMap((f) => (f.pedidoId ? [f.pedidoId] : [])))] } },
        select: { id: true, number: true, eventDate: true },
      }),
      etapasActuales(workspaceId, "PROYECTO", proyectos),
      nombresDeUsuarios(filas.map((f) => f.ownerUserId)),
    ]);
    const clienteDe = new Map(clientes.map((c) => [c.id, c]));
    const pedidoDe = new Map(pedidos.map((p) => [p.id, p]));
    for (const f of filas) {
      const cliente = clienteDe.get(f.clientId) ?? null;
      const pedido = f.pedidoId ? (pedidoDe.get(f.pedidoId) ?? null) : null;
      const telefono = cliente?.phone?.trim() || null;
      mapa.set(`PROYECTO:${f.id}`, {
        sujeto: "Proyecto",
        titulo: f.name,
        numero: f.number || null,
        href: hrefDeProyecto(f.id),
        cliente: cliente ? nombreDeContacto(cliente) : null,
        telefono,
        whatsapp: waIdDe(telefono),
        email: cliente?.email?.trim() || null,
        tipoEvento: null,
        evento: fechaValida(f.eventDate) ?? fechaValida(pedido?.eventDate ?? null),
        lugar: null,
        entrega: fechaValida(f.entregaPrometida) ?? fechaValida(f.finalDueDate),
        pedido: pedido ? { numero: pedido.number, href: `/pedidos/${encodeURIComponent(pedido.id)}` } : null,
        etapa: etapas.get(f.id) ?? null,
        responsable: f.ownerUserId !== null ? (nombres.get(f.ownerUserId) ?? null) : null,
        nota: f.description?.trim() || null,
      });
    }
  }

  const consultas = idsDe("CAPTACION");
  if (consultas.length > 0) {
    const filas = await prisma.serviceSalesLead.findMany({
      where: { workspaceId, id: { in: consultas } },
      select: { id: true, name: true, phone: true, email: true, eventType: true, eventDate: true, eventLocation: true, message: true },
    });
    const etapas = await etapasActuales(workspaceId, "CAPTACION", consultas);
    for (const f of filas) {
      const telefono = f.phone?.trim() || null;
      mapa.set(`CAPTACION:${f.id}`, {
        sujeto: "Consulta",
        titulo: f.name,
        numero: null,
        href: hrefDeConsulta(f.id),
        cliente: f.name,
        telefono,
        whatsapp: waIdDe(telefono),
        email: f.email?.trim() || null,
        tipoEvento: (SERVICE_LEAD_EVENT_TYPE_LABELS as Record<string, string>)[f.eventType] ?? f.eventType,
        evento: f.eventDate ? fechaDeConsulta(f.eventDate) : null,
        lugar: f.eventLocation?.trim() || null,
        entrega: null,
        pedido: null,
        etapa: etapas.get(f.id) ?? null,
        responsable: null,
        nota: f.message?.trim() || null,
      });
    }
  }
  return mapa;
}

/**
 * La fecha del formulario público se guarda como medianoche UTC (es de calendario); cualquier
 * otro instante se lee en hora argentina. Misma regla que `fechaDeEvento` de la ficha.
 */
function fechaDeConsulta(d: Date): string {
  const esCalendario = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0;
  return esCalendario ? d.toISOString().slice(0, 10) : diaYMinuto(d).fecha;
}

/** Nombre de la etapa en la que está el recorrido abierto de cada registro. */
async function etapasActuales(workspaceId: string, subjectType: string, ids: string[]): Promise<Map<string, string>> {
  const recorridos = await prisma.fotofficeJourney.findMany({
    where: { workspaceId, subjectType, subjectId: { in: ids }, closedAt: null },
    select: { subjectId: true, stageId: true },
    orderBy: { createdAt: "desc" },
  });
  const stageIds = [...new Set(recorridos.flatMap((r) => (r.stageId ? [r.stageId] : [])))];
  if (stageIds.length === 0) return new Map();
  const etapas = await prisma.fotofficeStage.findMany({ where: { id: { in: stageIds } }, select: { id: true, name: true } });
  const nombreDe = new Map(etapas.map((e) => [e.id, e.name]));
  const mapa = new Map<string, string>();
  for (const r of recorridos) {
    const nombre = r.stageId ? nombreDe.get(r.stageId) : undefined;
    if (nombre && !mapa.has(r.subjectId)) mapa.set(r.subjectId, nombre);
  }
  return mapa;
}

async function nombresDeUsuarios(ids: (number | null)[]): Promise<Map<number, string>> {
  const unicos = [...new Set(ids.filter((i): i is number => i !== null))];
  if (unicos.length === 0) return new Map();
  const filas = await prisma.user.findMany({ where: { id: { in: unicos } }, select: { id: true, name: true } });
  return new Map(filas.flatMap((u) => (u.name ? [[u.id, u.name] as const] : [])));
}
