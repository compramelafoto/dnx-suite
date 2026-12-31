import "server-only";
import { notaDeContesto } from "@/lib/agentes/seguimiento/mensaje";
import { ESTADOS_CAPTACION } from "@/lib/circuitos/constantes";
import { duenaDe, nombreDePersona } from "@/lib/consultas/duena";
import { nombreDeContacto } from "@/lib/pedidos/nombre-contacto";
import { escribirSistema, type ChatFila, type Tx } from "../acciones";
import type { ParcheChat } from "../reglas";

/**
 * Cuando el cliente contesta un seguimiento del agente, su chat de WhatsApp pasa directo a la dueña
 * de la consulta (con una nota del sistema, que es la que arma el aviso de «Mi día»).
 */

const DIAS_PARA_CONTESTAR = 30;
const DIA_MS = 86_400_000;

/**
 * Para un mensaje ENTRANTE: devuelve el parche que se suma al de `alEntrante` (vacío si no
 * corresponde) y, si cambia algo, deja la nota. Sólo cuentan los seguimientos que salieron por el
 * chat (TEXTO o PLANTILLA). Un chat que ya tiene alguien, sea la dueña u otra persona, no se toca.
 */
export async function pasarALaDuenaSiContesta(tx: Tx, workspaceId: string, chat: ChatFila, cuando: Date): Promise<ParcheChat> {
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
    select: { consultaLeadId: true, duenaUserId: true },
  });
  for (const s of enviados) {
    if ((await duenaDe(tx, workspaceId, s.consultaLeadId)) !== s.duenaUserId) continue;
    const cliente = await tx.client.findFirst({
      where: { id: chat.clientId, workspaceId },
      select: { firstName: true, lastName: true, businessName: true },
    });
    const nombre = nombreDeContacto(cliente).replace(/\s+/g, " ").trim();
    const nota = notaDeContesto(nombre, await nombreDePersona(s.duenaUserId, tx));
    // +2 ms: queda después del mensaje y de un eventual «Se reabrió».
    await escribirSistema(tx, workspaceId, chat.id, nota, new Date(cuando.getTime() + 2));
    return { estado: "HUMANO", asignadoUserId: s.duenaUserId, derivadoSinVerUserId: s.duenaUserId, botPausadoHasta: null };
  }
  return {};
}
