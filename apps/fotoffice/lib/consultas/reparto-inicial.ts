import "server-only";
import { prisma } from "@repo/db";
import { ESTADOS_CAPTACION } from "@/lib/circuitos/constantes";
import { OPCIONES_TRANSACCION } from "@/lib/circuitos/recorridos";
import { escribirSistema } from "@/lib/bandeja/acciones";
import { chatsBloqueados, DIAS_DISPONIBLES, duenosDelEspacio, tomasActivas } from "./disponibles";
import { bloquearConsulta, duenaDe, nombreDePersona, ponerDuenaEn, puedeSerDuena } from "./duena";

/**
 * Reparto inicial (agente de Seguimiento): se corre una vez, a mano, para ponerle dueña a las
 * consultas abiertas que no tienen, según quién tomó o atendió el chat del cliente. El
 * `workspaceId` lo pone quien corre el guion.
 */

export type MotivoReparto = "CHAT_ATENDIDO" | "CHAT_TOMADO" | "DISPONIBLES";
export type FilaReparto = { leadId: string; cliente: string; duena: number | null; motivo: MotivoReparto };

type Chat = {
  clientId: string | null;
  vendedorUserId: number | null;
  tomadoEn: Date | null;
  asignadoUserId: number | null;
  resueltoPorUserId: number | null;
};

/**
 * Si alguien tiene una toma activa del cliente en la Bandeja (cualquier canal), la consulta es de esa
 * persona; si no puede ser dueña (o hay tomas de más de una persona), queda en Disponibles: nunca va
 * a otra. Sin tomas, null (decide el chat de WhatsApp).
 */
async function segunLaToma(
  quienes: Set<number> | undefined,
  puede: (userId: number) => Promise<boolean>,
): Promise<{ duena: number | null; motivo: MotivoReparto } | null> {
  if (!quienes || quienes.size === 0) return null;
  const [unica] = [...quienes];
  if (quienes.size === 1 && (await puede(unica!))) return { duena: unica!, motivo: "CHAT_TOMADO" };
  return { duena: null, motivo: "DISPONIBLES" };
}

/** Qué dueña le toca según el chat: primero quien lo tomó, después quien lo tiene o lo resolvió. */
async function segunElChat(chat: Chat | undefined, puede: (userId: number) => Promise<boolean>): Promise<{ duena: number | null; motivo: MotivoReparto }> {
  if (chat) {
    if (chat.tomadoEn && chat.vendedorUserId !== null && (await puede(chat.vendedorUserId))) {
      return { duena: chat.vendedorUserId, motivo: "CHAT_TOMADO" };
    }
    for (const userId of [chat.asignadoUserId, chat.resueltoPorUserId]) {
      if (userId !== null && (await puede(userId))) return { duena: userId, motivo: "CHAT_ATENDIDO" };
    }
  }
  return { duena: null, motivo: "DISPONIBLES" };
}

/** Qué se haría con cada consulta abierta, de hasta 90 días y sin dueña. Sólo lee. */
export async function planDeReparto(workspaceId: string, ahora: Date): Promise<FilaReparto[]> {
  const duenos = await duenosDelEspacio(workspaceId);
  const consultas = await prisma.fotofficeConsulta.findMany({
    where: {
      workspaceId,
      createdAt: { gte: new Date(ahora.getTime() - DIAS_DISPONIBLES * 86_400_000) },
      OR: [{ vendedoraUserId: null }, { vendedoraUserId: { in: duenos } }],
    },
    orderBy: { createdAt: "desc" },
    select: { leadId: true, clientId: true },
  });
  if (consultas.length === 0) return [];
  const clientIds = [...new Set(consultas.map((c) => c.clientId))];
  const [leads, clientes, chats] = await Promise.all([
    prisma.serviceSalesLead.findMany({
      where: { workspaceId, id: { in: consultas.map((c) => c.leadId) }, status: { in: [...ESTADOS_CAPTACION] } },
      select: { id: true, name: true },
    }),
    prisma.client.findMany({ where: { workspaceId, id: { in: clientIds } }, select: { id: true, firstName: true, lastName: true, businessName: true } }),
    prisma.fotofficeWaChat.findMany({
      where: { workspaceId, clientId: { in: clientIds }, canal: "WHATSAPP" },
      orderBy: { ultimoMensajeEn: "desc" },
      select: { clientId: true, vendedorUserId: true, tomadoEn: true, asignadoUserId: true, resueltoPorUserId: true },
    }),
  ]);
  // Tomas activas en la Bandeja, de cualquier canal (Instagram incluido): mandan sobre todo lo demás.
  const tomas = new Map<string, Set<number>>();
  for (const t of await tomasActivas(prisma, workspaceId, clientIds)) {
    const quienes = tomas.get(t.clientId) ?? new Set<number>();
    quienes.add(t.userId);
    tomas.set(t.clientId, quienes);
  }
  const abiertas = new Map(leads.map((l) => [l.id, l.name]));
  const nombres = new Map(
    clientes.map((c) => [c.id, c.businessName?.trim() || [c.firstName, c.lastName].filter(Boolean).join(" ").trim()]),
  );
  // Vienen del más reciente al más viejo: queda el primero de cada cliente.
  const ultimoChat = new Map<string, Chat>();
  for (const chat of chats as Chat[]) if (chat.clientId && !ultimoChat.has(chat.clientId)) ultimoChat.set(chat.clientId, chat);

  const permisos = new Map<number, Promise<boolean>>();
  const puede = (userId: number) => {
    let r = permisos.get(userId);
    if (!r) permisos.set(userId, (r = puedeSerDuena(workspaceId, userId)));
    return r;
  };

  const filas: FilaReparto[] = [];
  for (const c of consultas) {
    if (!abiertas.has(c.leadId)) continue;
    const cliente = nombres.get(c.clientId) || abiertas.get(c.leadId) || "Sin nombre";
    filas.push({ leadId: c.leadId, cliente, ...(await segunLaToma(tomas.get(c.clientId), puede) ?? (await segunElChat(ultimoChat.get(c.clientId), puede))) });
  }
  return filas;
}

/**
 * Pone las dueñas del plan, una transacción por consulta y con los mismos candados que la Bandeja
 * (chats y después consulta). La que entretanto se cerró, consiguió dueña o cuyo chat tomó otra
 * persona en la Bandeja (cualquier canal) se saltea, así que se puede volver a correr. Como «Me la
 * quedo», el chat del cliente que estaba en Disponibles sale de ahí con la vendedora puesta. Las de
 * Disponibles no se tocan.
 */
export async function aplicarReparto(workspaceId: string, filas: FilaReparto[]): Promise<{ asignadas: number }> {
  let asignadas = 0;
  for (const { leadId, duena } of filas) {
    if (duena === null) continue;
    const consulta = await prisma.fotofficeConsulta.findFirst({ where: { workspaceId, leadId }, select: { clientId: true } });
    if (!consulta) continue;
    const nombre = await nombreDePersona(duena);
    const puesta = await prisma.$transaction(async (tx) => {
      const chats = await chatsBloqueados(tx, workspaceId, consulta.clientId);
      await bloquearConsulta(tx, workspaceId, leadId);
      const lead = await tx.serviceSalesLead.findFirst({ where: { id: leadId, workspaceId }, select: { status: true } });
      if (!lead || !(ESTADOS_CAPTACION as readonly string[]).includes(lead.status)) return false;
      if ((await duenaDe(tx, workspaceId, leadId)) !== null) return false;
      if ((await tomasActivas(tx, workspaceId, [consulta.clientId])).some((t) => t.userId !== duena)) return false;
      await ponerDuenaEn(tx, workspaceId, leadId, duena);
      const ahora = new Date();
      for (const chat of chats) {
        if (chat.motivoPase !== "EVENTO" || chat.asignadoUserId !== null) continue;
        await tx.fotofficeWaChat.update({ where: { id: chat.id }, data: { vendedorUserId: duena, motivoPase: null } });
        await escribirSistema(tx, workspaceId, chat.id, `La consulta quedó a nombre de ${nombre} (reparto inicial)`, ahora);
      }
      return true;
    }, OPCIONES_TRANSACCION);
    if (puesta) asignadas += 1;
  }
  return { asignadas };
}
