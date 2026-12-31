import "server-only";
import { prisma } from "@repo/db";
import { normalizarRol } from "@/lib/access/roles";
import { chatBloqueado, escribirSistema, type Tx } from "@/lib/bandeja/acciones";
import { alSoltar } from "@/lib/bandeja/reglas";
import { ESTADOS_CAPTACION } from "@/lib/circuitos/constantes";
import { OPCIONES_TRANSACCION } from "@/lib/circuitos/recorridos";
import { numeroDe } from "@/lib/numeracion/asignar";
import { vencio } from "@/lib/presupuestos/estados";
import { TIPO_CONSULTA } from "@/lib/service-leads/numero";
import { bloquearConsulta, duenaDe, MENSAJES_DUENA, nombreDePersona, ponerDuenaEn, puedeSerDuena } from "./duena";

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

export async function duenosDelEspacio(workspaceId: string): Promise<number[]> {
  const filas = await prisma.workspaceMembership.findMany({ where: { workspaceId, role: "WORKSPACE_OWNER" }, select: { userId: true } });
  return filas.map((f) => f.userId);
}

/**
 * Ventas tomadas en la Bandeja (`tomadoEn` y quien la tiene es la vendedora): cliente y persona. Las
 * tomas anteriores a la dueña de la consulta no la dejaron escrita, así que se miran en el chat.
 */
export async function tomasActivas(db: Tx | typeof prisma, workspaceId: string, clientIds: string[]): Promise<{ clientId: string; userId: number }[]> {
  const chats = (await db.fotofficeWaChat.findMany({
    where: { workspaceId, clientId: { in: clientIds }, tomadoEn: { not: null } },
    select: { clientId: true, asignadoUserId: true, vendedorUserId: true },
  })) as { clientId: string | null; asignadoUserId: number | null; vendedorUserId: number | null }[];
  return chats.flatMap((c) =>
    c.clientId && c.asignadoUserId !== null && c.asignadoUserId === c.vendedorUserId ? [{ clientId: c.clientId, userId: c.asignadoUserId }] : [],
  );
}

/** Consultas abiertas, de hasta 90 días, sin dueña y sin venta tomada en la Bandeja; la más nueva primero. */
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
  const tomados = new Set((await tomasActivas(prisma, workspaceId, consultas.map((c) => c.clientId))).map((t) => t.clientId));
  return consultas.flatMap((c) => {
    const lead = tomados.has(c.clientId) ? undefined : porId.get(c.leadId);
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

/** La dueña para mostrar en la ficha; null si la consulta no tiene. */
export async function duenaDeLaFicha(workspaceId: string, leadId: string): Promise<{ userId: number; nombre: string } | null> {
  const userId = await duenaDe(prisma, workspaceId, leadId);
  return userId === null ? null : { userId, nombre: await nombreDePersona(userId) };
}

/** La consulta del espacio con su estado, o el mensaje de por qué no se puede tocar. */
async function consultaAbierta(workspaceId: string, leadId: string): Promise<{ clientId: string } | { error: string }> {
  const consulta = await prisma.fotofficeConsulta.findFirst({ where: { workspaceId, leadId }, select: { clientId: true } });
  if (!consulta) return { error: MENSAJES_DUENA.noExiste };
  const lead = await prisma.serviceSalesLead.findFirst({ where: { id: leadId, workspaceId }, select: { status: true } });
  if (!lead) return { error: MENSAJES_DUENA.noExiste };
  return abierta(lead.status) ? consulta : { error: MENSAJES_DUENA.cerrada };
}

/** Los chats del cliente, bloqueados y releídos. Siempre ANTES de bloquear la consulta, como la Bandeja. */
export async function chatsBloqueados(tx: Tx, workspaceId: string, clientId: string) {
  const ids = await tx.fotofficeWaChat.findMany({ where: { workspaceId, clientId }, orderBy: { id: "asc" }, select: { id: true } });
  const chats = [];
  for (const { id } of ids) {
    const chat = await chatBloqueado(tx, workspaceId, id);
    if (chat) chats.push(chat);
  }
  return chats;
}

/** Corre una acción y convierte cualquier falla en un mensaje entendible. */
async function sinLanzar(accion: () => Promise<Resultado>): Promise<Resultado> {
  try {
    return await accion();
  } catch (e) {
    console.error("[fotoffice][consultas] falló una acción sobre la dueña", { error: (e as Error | null)?.name ?? "desconocido" });
    return no(MENSAJES_DUENA.fallo);
  }
}

/**
 * «Me la quedo». Con candado de fila y la escritura condicionada a que siga sin dueña: de dos
 * personas a la vez, una sola se la lleva. Si otra persona tiene la venta tomada en la Bandeja, no se
 * puede. Si el chat del cliente estaba en Disponibles sale de ahí, con la vendedora puesta, sin plazo
 * de 24 h y sin cambiar de estado.
 */
export async function tomarConsulta(ctx: Ctx, leadId: string): Promise<Resultado> {
  const { workspaceId, userId } = ctx;
  return sinLanzar(async () => {
    if (!(await puedeSerDuena(workspaceId, userId))) return no(MENSAJES_DUENA.noPuede);
    const consulta = await consultaAbierta(workspaceId, leadId);
    if ("error" in consulta) return no(consulta.error);
    const [duenos, nombre] = await Promise.all([duenosDelEspacio(workspaceId), nombreDePersona(userId)]);

    const otra = await prisma.$transaction(async (tx): Promise<number | null> => {
      const chats = await chatsBloqueados(tx, workspaceId, consulta.clientId);
      await bloquearConsulta(tx, workspaceId, leadId);
      const tomada = (await tomasActivas(tx, workspaceId, [consulta.clientId])).find((t) => t.userId !== userId);
      if (tomada) return tomada.userId;
      const antes = await duenaDe(tx, workspaceId, leadId);
      if (antes === userId) return null;
      if (antes !== null) return antes;
      const r = await tx.fotofficeConsulta.updateMany({
        where: { workspaceId, leadId, OR: [{ vendedoraUserId: null }, { vendedoraUserId: { in: duenos } }] },
        data: { vendedoraUserId: userId },
      });
      if (r.count === 0) return (await duenaDe(tx, workspaceId, leadId)) ?? 0;
      await ponerDuenaEn(tx, workspaceId, leadId, userId);

      const ahora = new Date();
      for (const chat of chats) {
        if (chat.motivoPase !== "EVENTO" || chat.asignadoUserId !== null) continue;
        await tx.fotofficeWaChat.update({ where: { id: chat.id }, data: { vendedorUserId: userId, motivoPase: null } });
        await escribirSistema(tx, workspaceId, chat.id, `${nombre} tomó la consulta desde Consultas`, ahora, userId);
      }
      return null;
    }, OPCIONES_TRANSACCION);
    if (otra === null) return { ok: true };
    return no(MENSAJES_DUENA.yaTiene.replace("<nombre>", await nombreDePersona(otra)));
  });
}

/**
 * Deja la consulta sin dueña: lo puede hacer la dueña, el dueño del espacio o un administrador. Si la
 * dueña tiene tomado el chat del cliente en la Bandeja, esa toma se suelta en la misma transacción
 * (como «Soltar» de la Bandeja: vuelve a Disponibles y lo atiende el bot, Ruling 23). Si lo tiene
 * tomado otra persona, no se suelta nada: se suelta desde la Bandeja.
 */
export async function soltarConsulta(ctx: Ctx, leadId: string): Promise<Resultado> {
  const { workspaceId, userId } = ctx;
  return sinLanzar(async () => {
    const consulta = await consultaAbierta(workspaceId, leadId);
    if ("error" in consulta) return no(consulta.error);
    const miembro = await prisma.workspaceMembership.findFirst({ where: { workspaceId, userId }, select: { role: true } });
    if (!miembro) return no(MENSAJES_DUENA.noSoltar);
    const rol = normalizarRol(miembro.role);
    const manda = rol === "OWNER" || rol === "ADMIN";
    const nombre = await nombreDePersona(userId);
    const r = await prisma.$transaction(async (tx): Promise<"ok" | "noSoltar" | { tomada: number }> => {
      // Candados: primero los chats, después la consulta (mismo orden que la Bandeja).
      const chats = await chatsBloqueados(tx, workspaceId, consulta.clientId);
      await bloquearConsulta(tx, workspaceId, leadId);
      const duena = await duenaDe(tx, workspaceId, leadId);
      if (duena === null) return "ok";
      if (duena !== userId && !manda) return "noSoltar";
      const tomados = chats.filter((c) => c.tomadoEn != null && c.asignadoUserId !== null);
      const ajeno = tomados.find((c) => c.asignadoUserId !== duena);
      if (ajeno) return { tomada: ajeno.asignadoUserId! };
      await ponerDuenaEn(tx, workspaceId, leadId, null);
      const ahora = new Date();
      for (const chat of tomados) {
        const regla = alSoltar(userId, nombre);
        await tx.fotofficeWaChat.update({ where: { id: chat.id }, data: regla.parche });
        if (regla.sistema) await escribirSistema(tx, workspaceId, chat.id, regla.sistema.texto, ahora, userId);
      }
      return "ok";
    }, OPCIONES_TRANSACCION);
    if (r === "ok") return { ok: true };
    if (r === "noSoltar") return no(MENSAJES_DUENA.noSoltar);
    return no(MENSAJES_DUENA.tomadaEnLaBandeja.replace("<nombre>", await nombreDePersona(r.tomada)));
  });
}
