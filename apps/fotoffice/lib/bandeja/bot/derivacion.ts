import "server-only";
import { prisma } from "@repo/db";
import { primerNombre } from "./eventos-con-portfolio";

/**
 * A quién le pasa el bot un chat (pedido de Daniel, 09/12/2026). Tres destinos:
 * - `atencion`: el equipo de atención al público del estudio (Configuración → WhatsApp). De ellas,
 *   la que tenga menos chats abiertos a su cargo; empate, la primera de la lista.
 * - `punto`: el responsable del punto de recepción del chat (el del último pedido del cliente con
 *   punto; si no hay, el único punto activo con responsable).
 * - `dueno`: el dueño del espacio.
 * Si no hay a quién, `null`: el chat queda sin asignar, como antes. Todos los que ven la Bandeja
 * siguen viendo el chat: asignar sólo dice quién responde.
 */

export const DESTINOS = ["atencion", "punto", "dueno"] as const;
export type Destino = (typeof DESTINOS)[number];
export type Responsable = { userId: number; nombre: string | null };

/** Puro: de las candidatas, la que tiene menos chats abiertos (empate: la primera). */
export function menosCargada(candidatas: number[], abiertos: Map<number, number>): number | null {
  let mejor: number | null = null;
  for (const id of candidatas) {
    if (mejor === null || (abiertos.get(id) ?? 0) < (abiertos.get(mejor) ?? 0)) mejor = id;
  }
  return mejor;
}

async function miembros(workspaceId: string): Promise<Map<number, string>> {
  const filas = (await prisma.workspaceMembership.findMany({ where: { workspaceId }, select: { userId: true, role: true } })) as { userId: number; role: string }[];
  return new Map(filas.map((f) => [f.userId, f.role]));
}

async function conNombre(userId: number): Promise<Responsable> {
  const u = (await prisma.user.findUnique({ where: { id: userId }, select: { name: true } })) as { name: string | null } | null;
  return { userId, nombre: primerNombre(u?.name) };
}

async function deAtencion(workspaceId: string, socios: Map<number, string>): Promise<number | null> {
  const conexion = (await prisma.fotofficeWaConexion.findUnique({ where: { workspaceId }, select: { atencionUserIds: true } })) as { atencionUserIds?: number[] } | null;
  const candidatas = (conexion?.atencionUserIds ?? []).filter((id) => socios.has(id));
  if (candidatas.length <= 1) return candidatas[0] ?? null;
  const abiertos = (await prisma.fotofficeWaChat.findMany({
    where: { workspaceId, estado: "HUMANO", asignadoUserId: { in: candidatas } },
    select: { asignadoUserId: true },
  })) as { asignadoUserId: number | null }[];
  const cuenta = new Map<number, number>();
  for (const c of abiertos) if (c.asignadoUserId !== null) cuenta.set(c.asignadoUserId, (cuenta.get(c.asignadoUserId) ?? 0) + 1);
  return menosCargada(candidatas, cuenta);
}

async function delPunto(workspaceId: string, chatId: string): Promise<number | null> {
  const chat = (await prisma.fotofficeWaChat.findUnique({ where: { id: chatId }, select: { clientId: true } })) as { clientId: string | null } | null;
  if (chat?.clientId) {
    const pedido = (await prisma.fotofficePedido.findFirst({
      where: { workspaceId, clientId: chat.clientId, puntoRecepcionId: { not: null } },
      orderBy: { createdAt: "desc" },
      select: { puntoRecepcionId: true },
    })) as { puntoRecepcionId: string | null } | null;
    if (pedido?.puntoRecepcionId) {
      const punto = (await prisma.fotofficePuntoRecepcion.findUnique({ where: { id: pedido.puntoRecepcionId }, select: { responsableUserId: true } })) as {
        responsableUserId: number | null;
      } | null;
      if (punto?.responsableUserId) return punto.responsableUserId;
    }
  }
  const puntos = (await prisma.fotofficePuntoRecepcion.findMany({
    where: { workspaceId, activo: true, responsableUserId: { not: null } },
    select: { responsableUserId: true },
  })) as { responsableUserId: number | null }[];
  const unicos = [...new Set(puntos.map((p) => p.responsableUserId).filter((id): id is number => id !== null))];
  return unicos.length === 1 ? unicos[0] : null;
}

/** El responsable para ese destino, o `null` (nunca lanza: si algo falla, el chat queda sin asignar). */
export async function responsableDeDerivacion(workspaceId: string, chatId: string, destino: Destino): Promise<Responsable | null> {
  try {
    const socios = await miembros(workspaceId);
    let userId: number | null = null;
    if (destino === "punto") userId = await delPunto(workspaceId, chatId);
    else if (destino === "dueno") userId = [...socios].find(([, rol]) => rol === "WORKSPACE_OWNER")?.[0] ?? null;
    // Sin responsable del punto, el chat va a atención al público.
    if (userId === null && destino !== "dueno") userId = await deAtencion(workspaceId, socios);
    if (userId === null || !socios.has(userId)) return null;
    return await conNombre(userId);
  } catch (e) {
    console.error("[fotoffice][whatsapp] no se pudo elegir a quién derivar", e instanceof Error ? e.name : "desconocido");
    return null;
  }
}
