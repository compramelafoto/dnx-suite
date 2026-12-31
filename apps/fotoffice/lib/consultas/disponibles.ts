import "server-only";
import { prisma } from "@repo/db";
import { normalizarRol } from "@/lib/access/roles";
import { chatBloqueado, escribirSistema } from "@/lib/bandeja/acciones";
import { ESTADOS_CAPTACION } from "@/lib/circuitos/constantes";
import { etiquetaDeUsuario } from "@/lib/listado/acceso";
import { numeroDe } from "@/lib/numeracion/asignar";
import { vencio } from "@/lib/presupuestos/estados";
import { TIPO_CONSULTA } from "@/lib/service-leads/numero";
import { duenaDe, MENSAJES_DUENA, ponerDuenaEn, puedeSerDuena } from "./duena";

/**
 * Las consultas sin dueña («Disponibles» de Consultas) y las acciones para tomarlas y soltarlas.
 * El `workspaceId` y el usuario salen siempre de la sesión: los pone quien llama.
 */

export const DIAS_DISPONIBLES = 90;

export type ConsultaDisponible = {
  leadId: string;
  numero: string | null;
  cliente: string;
  categoria: string;
  fechaEvento: string | null;
  creadaEn: string;
  presupuesto: { estado: string; vencido: boolean } | null;
  tieneChat: boolean;
};

type Ctx = { workspaceId: string; userId: number };
type Resultado = { ok: true } | { ok: false; error: string };

const no = (error: string): Resultado => ({ ok: false, error });
const abierta = (status: string) => (ESTADOS_CAPTACION as readonly string[]).includes(status);

async function duenosDelEspacio(workspaceId: string): Promise<number[]> {
  const filas = await prisma.workspaceMembership.findMany({ where: { workspaceId, role: "WORKSPACE_OWNER" }, select: { userId: true } });
  return filas.map((f) => f.userId);
}

/** Consultas abiertas, de hasta 90 días y sin dueña; la más nueva primero. */
async function sinDuena(workspaceId: string, ahora: Date) {
  const duenos = await duenosDelEspacio(workspaceId);
  const consultas = await prisma.fotofficeConsulta.findMany({
    where: {
      workspaceId,
      createdAt: { gte: new Date(ahora.getTime() - DIAS_DISPONIBLES * 86_400_000) },
      OR: [{ vendedoraUserId: null }, { vendedoraUserId: { in: duenos } }],
    },
    orderBy: { createdAt: "desc" },
    select: { leadId: true, clientId: true, categoryId: true, eventStartsAt: true, createdAt: true },
  });
  if (consultas.length === 0) return [];
  const leads = await prisma.serviceSalesLead.findMany({
    where: { workspaceId, id: { in: consultas.map((c) => c.leadId) }, status: { in: [...ESTADOS_CAPTACION] } },
    select: { id: true, name: true, eventDate: true },
  });
  const porId = new Map(leads.map((l) => [l.id, l]));
  return consultas.flatMap((c) => {
    const lead = porId.get(c.leadId);
    return lead ? [{ ...c, lead }] : [];
  });
}

export async function contarDisponibles(workspaceId: string, ahora: Date): Promise<number> {
  return (await sinDuena(workspaceId, ahora)).length;
}

export async function consultasDisponibles(workspaceId: string, ahora: Date): Promise<ConsultaDisponible[]> {
  const filas = await sinDuena(workspaceId, ahora);
  if (filas.length === 0) return [];
  const leadIds = filas.map((f) => f.leadId);
  const clientIds = [...new Set(filas.map((f) => f.clientId))];
  const [clientes, categorias, presupuestos, chats, numeros] = await Promise.all([
    prisma.client.findMany({ where: { workspaceId, id: { in: clientIds } }, select: { id: true, firstName: true, lastName: true, businessName: true } }),
    prisma.fotofficeConsultaCategoria.findMany({ where: { workspaceId, id: { in: [...new Set(filas.map((f) => f.categoryId))] } }, select: { id: true, name: true } }),
    prisma.fotofficePresupuesto.findMany({
      where: { workspaceId, consultaLeadId: { in: leadIds } },
      orderBy: { createdAt: "desc" },
      select: { consultaLeadId: true, status: true, validUntil: true },
    }),
    prisma.fotofficeWaChat.findMany({ where: { workspaceId, clientId: { in: clientIds } }, select: { clientId: true } }),
    numeroDe(workspaceId, TIPO_CONSULTA, leadIds),
  ]);
  const nombres = new Map(
    clientes.map((c) => [c.id, c.businessName?.trim() || [c.firstName, c.lastName].filter(Boolean).join(" ").trim()]),
  );
  const categoria = new Map(categorias.map((c) => [c.id, c.name]));
  const conChat = new Set(chats.map((c) => c.clientId));
  return filas.map((f) => {
    const p = presupuestos.find((x) => x.consultaLeadId === f.leadId);
    return {
      leadId: f.leadId,
      numero: numeros.get(f.leadId) ?? null,
      cliente: nombres.get(f.clientId) || f.lead.name || "Sin nombre",
      categoria: categoria.get(f.categoryId) ?? "Sin categoría",
      fechaEvento: (f.eventStartsAt ?? f.lead.eventDate)?.toISOString() ?? null,
      creadaEn: f.createdAt.toISOString(),
      presupuesto: p
        ? { estado: p.status, vencido: (p.status === "ENVIADO" || p.status === "VISTO") && vencio(p.validUntil, ahora) }
        : null,
      tieneChat: conChat.has(f.clientId),
    };
  });
}

async function nombreDe(userId: number): Promise<string> {
  const u = await prisma.user.findFirst({ where: { id: userId }, select: { id: true, name: true, email: true } });
  return u ? etiquetaDeUsuario(u) : "otra persona";
}

/** La dueña para mostrar en la ficha; null si la consulta no tiene. */
export async function duenaDeLaFicha(workspaceId: string, leadId: string): Promise<{ userId: number; nombre: string } | null> {
  const userId = await duenaDe(prisma, workspaceId, leadId);
  return userId === null ? null : { userId, nombre: await nombreDe(userId) };
}

/** La consulta del espacio con su estado, o el mensaje de por qué no se puede tocar. */
async function consultaAbierta(workspaceId: string, leadId: string): Promise<{ clientId: string } | { error: string }> {
  const consulta = await prisma.fotofficeConsulta.findFirst({ where: { workspaceId, leadId }, select: { clientId: true } });
  if (!consulta) return { error: MENSAJES_DUENA.noExiste };
  const lead = await prisma.serviceSalesLead.findFirst({ where: { id: leadId, workspaceId }, select: { status: true } });
  if (!lead) return { error: MENSAJES_DUENA.noExiste };
  return abierta(lead.status) ? consulta : { error: MENSAJES_DUENA.cerrada };
}

/**
 * «Me la quedo». Con candado de fila y la escritura condicionada a que siga sin dueña: de dos
 * personas a la vez, una sola se la lleva. Si el chat del cliente estaba en Disponibles de la Bandeja
 * sale de ahí, con la vendedora puesta, sin plazo de 24 h y sin cambiar de estado.
 */
export async function tomarConsulta(ctx: Ctx, leadId: string): Promise<Resultado> {
  const { workspaceId, userId } = ctx;
  if (!(await puedeSerDuena(workspaceId, userId))) return no(MENSAJES_DUENA.noPuede);
  const consulta = await consultaAbierta(workspaceId, leadId);
  if ("error" in consulta) return no(consulta.error);
  const [duenos, nombre] = await Promise.all([duenosDelEspacio(workspaceId), nombreDe(userId)]);

  const otra = await prisma.$transaction(async (tx): Promise<number | null> => {
    await tx.$executeRaw`SELECT 1 FROM "FotofficeConsulta" WHERE "workspaceId" = ${workspaceId} AND "leadId" = ${leadId} FOR UPDATE`;
    const antes = await duenaDe(tx, workspaceId, leadId);
    if (antes === userId) return null;
    if (antes !== null) return antes;
    const r = await tx.fotofficeConsulta.updateMany({
      where: { workspaceId, leadId, OR: [{ vendedoraUserId: null }, { vendedoraUserId: { in: duenos } }] },
      data: { vendedoraUserId: userId },
    });
    if (r.count === 0) return (await duenaDe(tx, workspaceId, leadId)) ?? 0;
    await ponerDuenaEn(tx, workspaceId, leadId, userId);

    const disponibles = await tx.fotofficeWaChat.findMany({
      where: { workspaceId, clientId: consulta.clientId, canal: "WHATSAPP", motivoPase: "EVENTO", asignadoUserId: null },
      select: { id: true },
    });
    const ahora = new Date();
    for (const { id } of disponibles) {
      const chat = await chatBloqueado(tx, workspaceId, id);
      if (!chat || chat.motivoPase !== "EVENTO" || chat.asignadoUserId !== null) continue;
      await tx.fotofficeWaChat.update({ where: { id }, data: { vendedorUserId: userId, motivoPase: null } });
      await escribirSistema(tx, workspaceId, id, `${nombre} tomó la consulta desde Consultas`, ahora, userId);
    }
    return null;
  });
  if (otra === null) return { ok: true };
  return no(MENSAJES_DUENA.yaTiene.replace("<nombre>", await nombreDe(otra)));
}

/** Deja la consulta sin dueña: lo puede hacer la dueña, el dueño del espacio o un administrador. */
export async function soltarConsulta(ctx: Ctx, leadId: string): Promise<Resultado> {
  const { workspaceId, userId } = ctx;
  const consulta = await consultaAbierta(workspaceId, leadId);
  if ("error" in consulta) return no(consulta.error);
  const miembro = await prisma.workspaceMembership.findFirst({ where: { workspaceId, userId }, select: { role: true } });
  if (!miembro) return no(MENSAJES_DUENA.noSoltar);
  const rol = normalizarRol(miembro.role);
  const manda = rol === "OWNER" || rol === "ADMIN";
  const hecho = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT 1 FROM "FotofficeConsulta" WHERE "workspaceId" = ${workspaceId} AND "leadId" = ${leadId} FOR UPDATE`;
    const duena = await duenaDe(tx, workspaceId, leadId);
    if (duena === null) return true;
    if (duena !== userId && !manda) return false;
    await ponerDuenaEn(tx, workspaceId, leadId, null);
    return true;
  });
  return hecho ? { ok: true } : no(MENSAJES_DUENA.noSoltar);
}
