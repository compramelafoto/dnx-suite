import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { sinPedido } from "@/lib/bandeja/ventas/presupuestos-del-cliente";
import { ESTADOS_CAPTACION } from "@/lib/circuitos/constantes";
import { etiquetaDeUsuario } from "@/lib/listado/acceso";
import { puedeSerResponsable } from "./ajustes";

/**
 * La dueña de una consulta (agente de Seguimiento): quien la vende y cobra la comisión. Es
 * `FotofficeConsulta.vendedoraUserId` y nunca es el dueño del espacio: una consulta a su nombre
 * cuenta como «sin dueña».
 */

type Tx = Prisma.TransactionClient;

export const MENSAJES_DUENA = {
  noPuede: "Esa persona no puede vender consultas.",
  /** `<nombre>` lo reemplaza quien muestra el mensaje. */
  yaTiene: "Esta consulta ya la tiene <nombre>.",
  noExiste: "No encontré esa consulta.",
  cerrada: "La consulta ya está cerrada.",
  fallo: "No se pudo guardar el cambio. Probá de nuevo.",
  noSoltar: "Sólo la dueña de la consulta, el dueño o un administrador pueden soltarla.",
  /** `<nombre>` lo reemplaza quien muestra el mensaje. */
  tomadaEnLaBandeja: "Este chat lo tiene <nombre> en la Bandeja: soltalo desde ahí.",
} as const;

/** El nombre de una persona para los mensajes. Dentro de una transacción, pasarle su `tx`. */
export async function nombreDePersona(userId: number, db: Tx | typeof prisma = prisma): Promise<string> {
  const u = await db.user.findFirst({ where: { id: userId }, select: { id: true, name: true, email: true } }).catch(() => null);
  return u ? etiquetaDeUsuario(u) : "otra persona";
}

/** Bloquea la fila de la consulta. Siempre DESPUÉS de los chats (mismo orden en todos lados). */
export async function bloquearConsulta(tx: Tx, workspaceId: string, leadId: string): Promise<void> {
  await tx.$executeRaw`SELECT 1 FROM "FotofficeConsulta" WHERE "workspaceId" = ${workspaceId} AND "leadId" = ${leadId} FOR UPDATE`;
}

async function esDuenoDelEspacio(db: Tx | typeof prisma, workspaceId: string, userId: number): Promise<boolean> {
  const m = await db.workspaceMembership.findFirst({ where: { workspaceId, userId, role: "WORKSPACE_OWNER" }, select: { userId: true } });
  return m !== null;
}

/**
 * ¿Puede ser dueña de consultas? Puede ser responsable de ellas y no es el dueño del espacio.
 * Dentro de una transacción, pasarle su `tx`.
 */
export async function puedeSerDuena(workspaceId: string, userId: number, db: Tx | typeof prisma = prisma): Promise<boolean> {
  if (!(await puedeSerResponsable(workspaceId, userId, { db }))) return false;
  return !(await esDuenoDelEspacio(db, workspaceId, userId));
}

/** La dueña de la consulta; null si no tiene (o si está a nombre del dueño del espacio). */
export async function duenaDe(db: Tx | typeof prisma, workspaceId: string, leadId: string): Promise<number | null> {
  const c = await db.fotofficeConsulta.findFirst({ where: { workspaceId, leadId }, select: { vendedoraUserId: true } });
  const userId = c?.vendedoraUserId ?? null;
  if (userId === null) return null;
  return (await esDuenoDelEspacio(db, workspaceId, userId)) ? null : userId;
}

/**
 * Pone, cambia o saca (`null`) la dueña, dentro de la transacción del llamador: sus presupuestos
 * sin pedido, sin aceptar y sin rechazar pasan a ella como vendedora (`ownerUserId` no se toca),
 * los chats de WhatsApp del cliente sólo ganan la vendedora (no cambian de estado: el bot sigue
 * atendiendo). Un chat con toma activa (`tomadoEn`) no se toca, ni se les escribe `null`. Las
 * propuestas de seguimiento pendientes pasan a la dueña nueva, o vencen si queda sin dueña. Si la
 * consulta NO tenía dueña, sus pendientes eran «sin dueña» (las aprueba la responsable del agente):
 * al tomarla alguien ya no hacen falta, y la dueña nueva recibe las suyas desde la corrida siguiente.
 * `antes`: la dueña que tenía, si quien llama ya escribió la nueva (por omisión se lee acá).
 * No valida permisos: eso lo hace quien llama. Devuelve cuántos presupuestos cambió.
 */
export async function ponerDuenaEn(
  tx: Tx,
  workspaceId: string,
  leadId: string,
  userId: number | null,
  opciones: { antes?: number | null } = {},
): Promise<{ presupuestos: number }> {
  const consulta = await tx.fotofficeConsulta.findFirst({ where: { workspaceId, leadId }, select: { clientId: true } });
  if (!consulta) return { presupuestos: 0 };
  const antes = opciones.antes !== undefined ? opciones.antes : await duenaDe(tx, workspaceId, leadId);
  await tx.fotofficeConsulta.updateMany({ where: { workspaceId, leadId }, data: { vendedoraUserId: userId } });

  const abiertos = { workspaceId, consultaLeadId: leadId, status: { notIn: ["ACEPTADO", "RECHAZADO"] } };
  const candidatos = await tx.fotofficePresupuesto.findMany({ where: abiertos, select: { id: true } });
  const libres = await sinPedido(tx, workspaceId, candidatos.map((p) => p.id));
  let presupuestos = 0;
  if (libres.length > 0) {
    const r = await tx.fotofficePresupuesto.updateMany({ where: { ...abiertos, id: { in: libres } }, data: { vendedorUserId: userId } });
    presupuestos = r.count;
  }

  // La venta tomada desde Disponibles exige `asignadoUserId === vendedorUserId`: pisarla la rompe.
  if (userId !== null) {
    await tx.fotofficeWaChat.updateMany({
      where: { workspaceId, clientId: consulta.clientId, canal: "WHATSAPP", tomadoEn: null },
      data: { vendedorUserId: userId },
    });
  }

  await tx.fotofficeSeguimiento.updateMany({
    where: { workspaceId, consultaLeadId: leadId, estado: "PENDIENTE" },
    data:
      userId === null
        ? { estado: "VENCIDA", resueltaEn: new Date() }
        : antes === null
          ? { estado: "YA_NO_HACE_FALTA", resueltaEn: new Date() }
          : { duenaUserId: userId },
  });
  return { presupuestos };
}

/** El `leadId` de la consulta abierta más reciente del cliente; null si no tiene ninguna. */
export async function consultaAbiertaDelCliente(db: Tx | typeof prisma, workspaceId: string, clientId: string): Promise<string | null> {
  const consultas = await db.fotofficeConsulta.findMany({
    where: { workspaceId, clientId },
    orderBy: { createdAt: "desc" },
    select: { leadId: true },
  });
  if (consultas.length === 0) return null;
  const abiertos = await db.serviceSalesLead.findMany({
    where: { workspaceId, id: { in: consultas.map((c) => c.leadId) }, status: { in: [...ESTADOS_CAPTACION] } },
    select: { id: true },
  });
  const ids = new Set(abiertos.map((l) => l.id));
  return consultas.find((c) => ids.has(c.leadId))?.leadId ?? null;
}

/**
 * Un chat que vuelve a Disponibles (lo sueltan o vence el plazo) deja sin dueña la consulta abierta
 * más reciente del cliente, sólo si la dueña era quien lo tenía. Las demás consultas no se tocan.
 */
export async function sacarDuenaDelCliente(tx: Tx, workspaceId: string, clientId: string, userId: number): Promise<void> {
  const leadId = await consultaAbiertaDelCliente(tx, workspaceId, clientId);
  if (!leadId) return;
  const c = await tx.fotofficeConsulta.findFirst({ where: { workspaceId, leadId }, select: { vendedoraUserId: true } });
  if (c?.vendedoraUserId === userId) await ponerDuenaEn(tx, workspaceId, leadId, null);
}
