import "server-only";
import { prisma } from "@repo/db";
import { responder } from "@/lib/bandeja/acciones";
import { ctxDeUsuario } from "@/lib/bandeja/ctx-de-usuario";
import { detalleDeError } from "@/lib/bandeja/registro";
import { leerAjustes, esCuentaPropia } from "./ajustes";
import { nombresDeChats } from "./datos";
import { cierreDeVentana } from "./reglas";
import { tieneHuecos } from "./textos";

/**
 * Lo que espera la aprobación de una persona (§6 del diseño 2026-12-27). `resolverPropuesta` es el
 * ÚNICO lugar que envía, y exige saber quién la aprobó por Telegram o por su sesión: el conector con
 * Claude puede crear propuestas, nunca resolverlas.
 */

const DIA_MS = 86_400_000;
const TEXTO_MAXIMO = 4096;
/** Pasado este tiempo, una que quedó a medio enviar ya no se va a confirmar sola. */
const MINUTOS_COLGADA = 10;

export type Quien = { workspaceId: string; userId: number; via: "TELEGRAM" | "SESION" };
export type AccionPropuesta = { tipo: "ENVIAR" } | { tipo: "CORREGIR"; texto: string } | { tipo: "RECHAZAR" };
export type ResultadoPropuesta = { ok: boolean; texto: string };

export type NuevaPropuesta = {
  workspaceId: string;
  chatId: string;
  texto: string;
  /** La cuenta con la que se envía: la que tiene el chat. */
  userId: number;
  origen: "VIGIA" | "CLAUDE";
  pedidaPorUserId?: number;
  /** Qué necesita el cliente, para mostrarlo junto a la respuesta. */
  resumen?: string | null;
  /** Cómo estaba el chat cuando se leyó la charla. Si ya cambió, la respuesta quedó vieja y no se guarda. */
  visto?: { ultimoEntranteEn: Date | null; ultimoMensajeEn: Date };
  ahora: Date;
};

export async function crearPropuesta(p: NuevaPropuesta): Promise<{ ok: true; id: string } | { ok: false; error: string; /** El chat cambió desde que se leyó. */ cambio?: true }> {
  const no = (error: string) => ({ ok: false as const, error });
  const texto = p.texto.trim();
  if (!texto) return no("Falta el texto de la respuesta.");
  if (texto.length > TEXTO_MAXIMO) return no("La respuesta puede tener hasta 4096 caracteres.");
  const chat = await prisma.fotofficeWaChat.findFirst({
    where: { id: p.chatId, workspaceId: p.workspaceId },
    select: { id: true, asignadoUserId: true, motivoPase: true, ultimoEntranteEn: true, ultimoMensajeEn: true },
  });
  if (!chat) return no("No encontramos ese chat.");
  if (p.visto && (p.visto.ultimoEntranteEn?.getTime() !== chat.ultimoEntranteEn?.getTime() || p.visto.ultimoMensajeEn.getTime() !== chat.ultimoMensajeEn.getTime())) {
    return { ok: false, error: "Hubo mensajes nuevos en el chat.", cambio: true };
  }
  const cierre = cierreDeVentana(chat.ultimoEntranteEn);
  if (!cierre || cierre.getTime() <= p.ahora.getTime()) {
    return no("Pasaron más de 24 horas desde el último mensaje del cliente: no se le puede escribir texto libre. Hay que llamarlo o usar una plantilla.");
  }
  if (chat.asignadoUserId !== null && chat.asignadoUserId !== p.userId) return no("Ese chat lo atiende otra persona.");
  if (chat.asignadoUserId === null && chat.motivoPase === "EVENTO") return no("Es una consulta de evento disponible para el equipo: primero hay que tomarla.");

  const id = await prisma.$transaction(async (tx) => {
    await tx.fotofficePropuesta.updateMany({
      where: { workspaceId: p.workspaceId, chatId: chat.id, estado: "PENDIENTE" },
      data: { estado: "RECHAZADA", resultado: "La reemplazó otra propuesta.", resueltaEn: p.ahora },
    });
    const creada = await tx.fotofficePropuesta.create({
      data: {
        workspaceId: p.workspaceId, tipo: "MENSAJE", chatId: chat.id, texto, origen: p.origen, userId: p.userId,
        pedidaPorUserId: p.pedidaPorUserId ?? null, esperaDesde: chat.ultimoEntranteEn, createdAt: p.ahora,
        datos: { resumen: p.resumen ?? null, asignadoUserId: chat.asignadoUserId, ultimoMensajeEn: chat.ultimoMensajeEn.toISOString() },
        venceEn: new Date(Math.min(cierre.getTime(), p.ahora.getTime() + DIA_MS)),
      },
      select: { id: true },
    });
    return creada.id;
  });
  return { ok: true, id };
}

type Fila = NonNullable<Awaited<ReturnType<typeof prisma.fotofficePropuesta.findFirst>>>;
const datoDe = (p: Pick<Fila, "datos">, clave: string): unknown =>
  p.datos && typeof p.datos === "object" && !Array.isArray(p.datos) ? (p.datos as Record<string, unknown>)[clave] : undefined;

type ChatAhora = { estado: string; asignadoUserId: number | null; ultimoEntranteEn: Date | null; ultimoMensajeEn: Date };

/** Por qué ya no corresponde enviarla según cómo está el chat ahora, o null si sigue igual. */
function cambioDelChat(p: Fila, chat: ChatAhora): string | null {
  if (chat.estado === "RESUELTO") return "El chat ya está resuelto: no se envió.";
  if (chat.asignadoUserId !== (datoDe(p, "asignadoUserId") ?? null)) return "El chat cambió de responsable: no se envió.";
  if (chat.ultimoEntranteEn?.getTime() !== p.esperaDesde?.getTime()) return "El cliente escribió de nuevo: no se envió. Mirá el chat antes de contestar.";
  // Cubre también una respuesta del celular que se registró tarde, con hora anterior a la propuesta.
  if (chat.ultimoMensajeEn.toISOString() !== datoDe(p, "ultimoMensajeEn")) return "Ya hay otra respuesta en el chat: no se envió. Miralo antes de contestar.";
  return null;
}

async function queCambio(p: Fila): Promise<string | null> {
  const chat = p.chatId === null ? null : await prisma.fotofficeWaChat.findFirst({
    where: { id: p.chatId, workspaceId: p.workspaceId },
    select: { estado: true, asignadoUserId: true, ultimoEntranteEn: true, ultimoMensajeEn: true },
  });
  if (!chat) return "No encontramos ese chat.";
  const cambio = cambioDelChat(p, chat);
  if (cambio) return cambio;
  const respuesta = await prisma.fotofficeWaMensaje.findFirst({
    where: {
      workspaceId: p.workspaceId, chatId: p.chatId!, direccion: "SALIENTE", autor: { in: ["USUARIO", "CELULAR"] },
      estadoEnvio: { not: "FALLO" }, createdAt: { gt: p.createdAt },
    },
    select: { id: true },
  });
  return respuesta ? "Alguien del equipo ya le contestó: no se envió." : null;
}

export type DepsResolver = { ahora?: Date; responder?: typeof responder; ctxDe?: typeof ctxDeUsuario; clientToken?: string };

export async function resolverPropuesta(quien: Quien, id: string, accion: AccionPropuesta, d: DepsResolver = {}): Promise<ResultadoPropuesta> {
  const ahora = d.ahora ?? new Date();
  const no = (texto: string): ResultadoPropuesta => ({ ok: false, texto });
  const ajustes = await leerAjustes(quien.workspaceId);
  if (!ajustes || !esCuentaPropia(ajustes, quien.userId)) return no("No tenés permiso para aprobar esto.");
  const p = await prisma.fotofficePropuesta.findFirst({ where: { id, workspaceId: quien.workspaceId } });
  if (!p) return no("No encontramos esa propuesta.");
  if (p.estado !== "PENDIENTE") return no("Esta propuesta ya estaba resuelta.");

  /** Pasa de PENDIENTE a otro estado una sola vez, aunque lleguen dos toques juntos. */
  const tomar = async (data: { estado: string; resultado?: string; texto?: string; aprobadaPorUserId?: number }) =>
    (await prisma.fotofficePropuesta.updateMany({ where: { id: p.id, estado: "PENDIENTE" }, data: { ...data, resueltaEn: ahora } })).count === 1;
  const cerrar = (estado: "HECHA" | "FALLO" | "VENCIDA", resultado: string) =>
    prisma.fotofficePropuesta.update({ where: { id: p.id }, data: { estado, resultado, aprobadaPorUserId: quien.userId, resueltaEn: ahora } });

  if (accion.tipo === "RECHAZAR") {
    // Con quién la descartó: el vigía da por atendida esa espera (las reemplazadas no lo llevan).
    return (await tomar({ estado: "RECHAZADA", resultado: "No hacía falta.", aprobadaPorUserId: quien.userId })) ? { ok: true, texto: "Listo, no se envía nada." } : no("Esta propuesta ya estaba resuelta.");
  }
  if (p.venceEn.getTime() <= ahora.getTime()) {
    await tomar({ estado: "VENCIDA", resultado: "Se venció el plazo para enviarla." });
    return no("Se venció el plazo para enviarla.");
  }
  const texto = (accion.tipo === "CORREGIR" ? accion.texto : (p.texto ?? "")).trim();
  if (!texto) return no("Escribí el mensaje antes de enviarlo.");
  if (texto.length > TEXTO_MAXIMO) return no("El mensaje puede tener hasta 4096 caracteres.");
  if (tieneHuecos(texto)) return no("Falta completar lo que está entre corchetes.");

  if (!(await tomar({ estado: "EJECUTANDO", texto }))) return no("Esta propuesta ya estaba resuelta.");
  try {
    const cambio = await queCambio(p);
    if (cambio) {
      await cerrar("VENCIDA", cambio);
      return no(cambio);
    }
    const ctx = await (d.ctxDe ?? ctxDeUsuario)(p.workspaceId, p.userId);
    if (!ctx) {
      await cerrar("FALLO", "La cuenta que tiene el chat no puede responder desde la Bandeja.");
      return no("La cuenta que tiene el chat no puede responder desde la Bandeja.");
    }
    const r = await (d.responder ?? responder)(ctx, p.chatId!, texto, d.clientToken ?? `prop-${p.id}`);
    if (!r.ok) {
      await cerrar("FALLO", r.error);
      return no(r.error);
    }
    const resultado = r.aviso ?? (r.estadoEnvio === "SIMULADO" ? "Modo de prueba: no salió a WhatsApp." : "Enviado.");
    await cerrar("HECHA", resultado);
    return { ok: true, texto: resultado };
  } catch (e) {
    console.error("[vigia] falló al enviar una propuesta", detalleDeError(e));
    const texto = "No pudimos confirmar el envío: revisá el chat antes de volver a escribir.";
    await cerrar("FALLO", texto).catch(() => undefined);
    return no(texto);
  }
}

export type PropuestaVista = {
  id: string;
  chatId: string;
  cliente: string;
  texto: string;
  resumen: string | null;
  origen: string;
  /** Le falta completar algo entre corchetes: no se puede enviar sin corregir. */
  faltanDatos: boolean;
  creadaEn: Date;
  venceEn: Date;
};

export async function propuestasPendientes(workspaceId: string, userIds: readonly number[], ahora: Date): Promise<PropuestaVista[]> {
  const filas = await prisma.fotofficePropuesta.findMany({
    where: { workspaceId, estado: "PENDIENTE", tipo: "MENSAJE", userId: { in: [...userIds] }, venceEn: { gt: ahora } },
    orderBy: { venceEn: "asc" },
    take: 50,
  });
  const chats = await prisma.fotofficeWaChat.findMany({
    where: { workspaceId, id: { in: filas.flatMap((f) => (f.chatId ? [f.chatId] : [])) } },
    select: {
      id: true, canal: true, waId: true, nombre: true, usuarioInstagram: true, clientId: true, estado: true, asignadoUserId: true, ultimoEntranteEn: true, ultimoMensajeEn: true,
    },
  });
  const nombres = await nombresDeChats(workspaceId, chats);
  const porId = new Map(chats.map((c) => [c.id, c]));
  return filas.flatMap((f) => {
    const chat = f.chatId ? porId.get(f.chatId) : undefined;
    // Ya contestado, resuelto o de otra persona: tocarla no enviaría nada, así que no se muestra.
    if (!f.chatId || !chat || cambioDelChat(f, chat)) return [];
    const cliente = nombres.get(f.chatId)!;
    const resumen = datoDe(f, "resumen");
    return [{
      id: f.id, chatId: f.chatId, cliente, texto: f.texto ?? "", resumen: typeof resumen === "string" ? resumen : null, origen: f.origen,
      faltanDatos: tieneHuecos(f.texto ?? ""), creadaEn: f.createdAt, venceEn: f.venceEn,
    }];
  });
}

/** La propuesta pendiente de la tarjeta de Telegram que se citó, si la hay. */
export async function propuestaDeTarjeta(workspaceId: string, telegramChatId: string, telegramMessageId: string): Promise<string | null> {
  const p = await prisma.fotofficePropuesta.findFirst({ where: { workspaceId, telegramChatId, telegramMessageId, estado: "PENDIENTE" }, select: { id: true } });
  return p?.id ?? null;
}

/** Las esperas que una persona dio por atendidas con «No hace falta», como `chatId|último mensaje del cliente`. */
export async function esperasDescartadas(workspaceId: string, chatIds: readonly string[]): Promise<Set<string>> {
  const filas = await prisma.fotofficePropuesta.findMany({
    where: { workspaceId, chatId: { in: [...chatIds] }, estado: "RECHAZADA", aprobadaPorUserId: { not: null } },
    select: { chatId: true, esperaDesde: true },
  });
  return new Set(filas.flatMap((f) => (f.esperaDesde ? [`${f.chatId}|${f.esperaDesde.getTime()}`] : [])));
}

/** Daniel ya le escribió al cliente por otro lado (citó la tarjeta): lo pendiente de ese chat no se envía. */
export async function anularPendientesDelChat(workspaceId: string, chatId: string, ahora: Date): Promise<void> {
  await prisma.fotofficePropuesta.updateMany({
    where: { workspaceId, chatId, estado: "PENDIENTE" },
    data: { estado: "RECHAZADA", resultado: "Se contestó con otro texto.", resueltaEn: ahora },
  });
}

/** Limpieza de cada corrida: las que se pasaron de plazo y las que quedaron a medio enviar. */
export async function cerrarVencidas(workspaceId: string, ahora: Date): Promise<void> {
  await prisma.fotofficePropuesta.updateMany({
    where: { workspaceId, estado: "PENDIENTE", venceEn: { lte: ahora } },
    data: { estado: "VENCIDA", resultado: "Se venció el plazo para enviarla.", resueltaEn: ahora },
  });
  await prisma.fotofficePropuesta.updateMany({
    where: { workspaceId, estado: "EJECUTANDO", resueltaEn: { lt: new Date(ahora.getTime() - MINUTOS_COLGADA * 60_000) } },
    data: { estado: "FALLO", resultado: "No pudimos confirmar el envío: revisá el chat." },
  });
}
