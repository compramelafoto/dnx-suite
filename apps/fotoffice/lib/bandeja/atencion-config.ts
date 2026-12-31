import "server-only";
import { prisma } from "@repo/db";
import { personasDeLaBandeja, type PersonaDeLaBandeja } from "./equipo";

/**
 * Configuración → WhatsApp → «A quién pasa el bot los chats»: quiénes forman atención al público
 * (`FotofficeWaConexion.atencionUserIds`), y para mostrar, el responsable de cada punto y el dueño.
 */

export type AtencionConfig = {
  elegidas: number[];
  /** Personas que pueden atender la Bandeja (Gestionar): las opciones del formulario. */
  opciones: PersonaDeLaBandeja[];
  puntos: { nombre: string; responsable: string | null }[];
  dueno: string | null;
};

/** Puro: deja sólo los ids que son opciones válidas, sin repetir y en el orden de las opciones. */
export function filtrarAtencion(pedidos: unknown[], opciones: { userId: number }[]): number[] {
  const set = new Set(pedidos.map((v) => (typeof v === "string" && /^[1-9][0-9]{0,9}$/.test(v) ? Number(v) : typeof v === "number" ? v : NaN)));
  return opciones.map((o) => o.userId).filter((id) => set.has(id));
}

export async function leerAtencion(workspaceId: string): Promise<AtencionConfig> {
  const [conexion, personas, puntos, dueno] = await Promise.all([
    prisma.fotofficeWaConexion.findUnique({ where: { workspaceId }, select: { atencionUserIds: true } }),
    personasDeLaBandeja(workspaceId),
    prisma.fotofficePuntoRecepcion.findMany({ where: { workspaceId, activo: true }, select: { nombre: true, responsableUserId: true }, orderBy: { nombre: "asc" } }),
    prisma.workspaceMembership.findFirst({ where: { workspaceId, role: "WORKSPACE_OWNER" }, orderBy: { createdAt: "asc" }, select: { userId: true } }),
  ]);
  const opciones = personas.filter((p) => p.puedeOperar);
  const nombre = (id: number | null | undefined) => (id ? personas.find((p) => p.userId === id)?.nombre ?? null : null);
  return {
    elegidas: (conexion?.atencionUserIds ?? []).filter((id) => opciones.some((o) => o.userId === id)),
    opciones,
    puntos: puntos.map((p) => ({ nombre: p.nombre, responsable: nombre(p.responsableUserId) })),
    dueno: nombre(dueno?.userId),
  };
}

export async function guardarAtencion(workspaceId: string, pedidos: unknown[]): Promise<number[]> {
  const opciones = (await personasDeLaBandeja(workspaceId)).filter((p) => p.puedeOperar);
  const ids = filtrarAtencion(pedidos, opciones);
  await prisma.fotofficeWaConexion.upsert({
    where: { workspaceId },
    update: { atencionUserIds: ids },
    create: { workspaceId, atencionUserIds: ids },
  });
  return ids;
}
