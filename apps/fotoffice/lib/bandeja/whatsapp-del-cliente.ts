import "server-only";
import { prisma } from "@repo/db";
import { waIdDe } from "./telefono";

/** El WhatsApp del cliente: el de su chat en la Bandeja (el más reciente) o, si no hay, el de su teléfono. */
export async function whatsappDelCliente(workspaceId: string, clientId: string | null, telefono: string | null): Promise<string | null> {
  if (clientId) {
    const chat = await prisma.fotofficeWaChat.findFirst({ where: { workspaceId, clientId, canal: "WHATSAPP" }, orderBy: { ultimoMensajeEn: "desc" }, select: { waId: true } });
    if (chat) return chat.waId;
  }
  return waIdDe(telefono);
}
