import "server-only";
import { prisma } from "@repo/db";
import { paquetesDeLaCategoria } from "@/lib/bandeja/bot/eventos-con-portfolio-servidor";
import { buildWhatsappUrl } from "@/lib/contact/whatsapp";
import { diaDeCalendario } from "@/lib/consultas/fechas";
import { diaEnBuenosAires } from "./estados";
import { armarOpcionEconomica, mensajeOpcionEconomica, type OpcionEconomica } from "./opcion-economica";
import { buscarEnlace } from "./publico";
import { sitioDelWorkspace } from "./sitio";
import type { VistaPublica } from "./vista-publica";

/**
 * El paquete con QR para ofrecer en el enlace público de una cotización, al precio de hoy de la
 * propuesta modelo de la categoría de la consulta. null si no corresponde (ver `armarOpcionEconomica`)
 * o si algo falla: la cotización se ve igual, sin el botón. Nunca lanza.
 */
export async function opcionEconomicaDelEnlace(workspaceId: string, token: string, vista: VistaPublica, ahora: Date = new Date()): Promise<OpcionEconomica | null> {
  if (vista.estado !== "ACTIVO" && vista.estado !== "VENCIDO") return null;
  try {
    const enlace = await buscarEnlace(workspaceId, token, ahora);
    if (!enlace) return null;
    const [consulta, lead] = await Promise.all([
      prisma.fotofficeConsulta.findFirst({ where: { workspaceId, leadId: enlace.leadId }, select: { categoryId: true, eventStartsAt: true } }),
      prisma.serviceSalesLead.findFirst({ where: { workspaceId, id: enlace.leadId }, select: { eventDate: true } }),
    ]);
    if (!consulta?.categoryId) return null;
    const evento = consulta.eventStartsAt ?? lead?.eventDate ?? null;
    return armarOpcionEconomica({
      vista,
      paquetes: await paquetesDeLaCategoria(workspaceId, consulta.categoryId, "", ahora),
      hoy: diaEnBuenosAires(ahora),
      fechaEvento: evento ? diaDeCalendario(evento) : null,
    });
  } catch (e) {
    console.error("[presupuestos] no se pudo armar la opción económica", { codigo: (e as { code?: unknown } | null)?.code ?? "desconocido" });
    return null;
  }
}

/**
 * El WhatsApp para pedirla: el número que atiende el bot (la conexión real de la Bandeja) y, si no
 * hay, el de contacto de la organización. null si ninguno sirve.
 */
export async function whatsappOpcionEconomica(workspaceId: string, vista: VistaPublica): Promise<string | null> {
  const mensaje = mensajeOpcionEconomica(vista.ficha?.nombrePila ?? null, vista.numero);
  try {
    const c = await prisma.fotofficeWaConexion.findUnique({ where: { workspaceId }, select: { modo: true, displayPhone: true } });
    const delBot = c?.modo === "REAL" ? buildWhatsappUrl(c.displayPhone, mensaje) : null;
    return delBot ?? buildWhatsappUrl((await sitioDelWorkspace(workspaceId))?.whatsapp, mensaje);
  } catch {
    return null;
  }
}
