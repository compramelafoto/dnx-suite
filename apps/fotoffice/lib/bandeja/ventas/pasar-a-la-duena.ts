import "server-only";
import { prisma } from "@repo/db";
import { notaDeContesto, notaDeContestoSinDuena } from "@/lib/agentes/seguimiento/mensaje";
import { ESTADOS_CAPTACION } from "@/lib/circuitos/constantes";
import { duenaDe, nombreDePersona } from "@/lib/consultas/duena";
import { nombreDeContacto } from "@/lib/pedidos/nombre-contacto";
import { chatBloqueado, escribirSistema, type ChatFila, type Tx } from "../acciones";
import type { ParcheChat } from "../reglas";

/**
 * Cuando el cliente contesta un seguimiento del agente, su chat de WhatsApp pasa directo a la dueña
 * de la consulta (con una nota del sistema, que es la que arma el aviso de «Mi día»). Sólo con el primer
 * mensaje del cliente después del seguimiento. Si la consulta no tiene dueña (seguimiento sin dueña,
 * o la soltaron después), el chat no pasa a nadie: queda en Disponibles, lo sigue atendiendo el bot y
 * en Consultas → Disponibles aparece primero con «Respondió».
 */

/** Qué hizo el pase: a la dueña, a Disponibles (consulta sin dueña) o nada. */
export type Pase = "DUENA" | "DISPONIBLE" | null;

/** El chat queda libre para quien lo tome, con el bot atendiendo (como lo marca el bot, `alMarcarDisponible`). */
const PARCHE_DISPONIBLE: ParcheChat = { estado: "BOT", asignadoUserId: null, botPausadoHasta: null, motivoPase: "EVENTO", tomadoEn: null, liberarSiSinRespuestaEn: null };

const DIAS_PARA_CONTESTAR = 30;
const DIA_MS = 86_400_000;

/**
 * Para un mensaje ENTRANTE: devuelve el parche que se suma al de `alEntrante` (vacío si no
 * corresponde) y, si cambia algo, deja la nota. Sólo cuentan los seguimientos que salieron por el
 * chat (TEXTO o PLANTILLA). Un chat que ya tiene alguien, sea la dueña u otra persona (asignado o con
 * una toma activa), no se toca. `mensajeId`: el mensaje que se está procesando.
 */
export async function pasarALaDuenaSiContesta(tx: Tx, workspaceId: string, chat: ChatFila, mensajeId: string, cuando: Date): Promise<ParcheChat> {
  if (chat.canal !== "WHATSAPP" || !chat.clientId || chat.asignadoUserId !== null) return {};
  const consultas = await tx.fotofficeConsulta.findMany({ where: { workspaceId, clientId: chat.clientId }, select: { leadId: true } });
  if (consultas.length === 0) return {};
  const abiertos = await tx.serviceSalesLead.findMany({
    where: { workspaceId, id: { in: consultas.map((c) => c.leadId) }, status: { in: [...ESTADOS_CAPTACION] } },
    select: { id: true },
  });
  if (abiertos.length === 0) return {};
  const enviados = await tx.fotofficeSeguimiento.findMany({
    where: {
      workspaceId,
      consultaLeadId: { in: abiertos.map((l) => l.id) },
      estado: "ENVIADA",
      via: { in: ["TEXTO", "PLANTILLA"] },
      resueltaEn: { gte: new Date(cuando.getTime() - DIAS_PARA_CONTESTAR * DIA_MS), lte: cuando },
    },
    orderBy: { resueltaEn: "desc" },
    select: { consultaLeadId: true, duenaUserId: true, resueltaEn: true },
  });
  for (const s of enviados) {
    const duena = await duenaDe(tx, workspaceId, s.consultaLeadId);
    const sinDuena = duena === null;
    if (!sinDuena && duena !== s.duenaUserId) continue;
    if (chat.tomadoEn != null && (sinDuena || chat.vendedorUserId !== s.duenaUserId)) return {};
    const yaHabiaContestado = await tx.fotofficeWaMensaje.findFirst({
      where: { workspaceId, chatId: chat.id, direccion: "ENTRANTE", createdAt: { gt: s.resueltaEn! }, id: { not: mensajeId } },
      select: { id: true },
    });
    if (yaHabiaContestado) return {};
    const cliente = await tx.client.findFirst({
      where: { id: chat.clientId, workspaceId },
      select: { firstName: true, lastName: true, businessName: true },
    });
    const nombre = nombreDeContacto(cliente).replace(/\s+/g, " ").trim();
    const nota = sinDuena ? notaDeContestoSinDuena(nombre) : notaDeContesto(nombre, await nombreDePersona(s.duenaUserId, tx));
    // +2 ms: queda después del mensaje y de un eventual «Se reabrió».
    await escribirSistema(tx, workspaceId, chat.id, nota, new Date(cuando.getTime() + 2));
    if (sinDuena) return PARCHE_DISPONIBLE;
    return { estado: "HUMANO", asignadoUserId: s.duenaUserId, derivadoSinVerUserId: s.duenaUserId, botPausadoHasta: null };
  }
  return {};
}

/**
 * El pase en su propia transacción, con el candado del chat: se corre DESPUÉS de guardar el mensaje,
 * para que una falla acá no lo deshaga. Devuelve si el chat pasó a la dueña, a Disponibles o nada.
 */
export async function aplicarPaseALaDuena(workspaceId: string, chatId: string, mensajeId: string, cuando: Date): Promise<Pase> {
  return prisma.$transaction(async (tx): Promise<Pase> => {
    const chat = await chatBloqueado(tx, workspaceId, chatId);
    if (!chat) return null;
    const parche = await pasarALaDuenaSiContesta(tx, workspaceId, chat, mensajeId, cuando);
    if (Object.keys(parche).length === 0) return null;
    await tx.fotofficeWaChat.update({ where: { id: chat.id }, data: parche });
    return parche.asignadoUserId === null ? "DISPONIBLE" : "DUENA";
  });
}
