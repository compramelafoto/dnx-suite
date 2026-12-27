import "server-only";
import { prisma } from "@repo/db";
import { z } from "zod";
import { textoDeEspera } from "@/lib/bandeja/espera";
import { personasDeLaBandeja } from "@/lib/bandeja/equipo";
import { chatsEnEspera, nombresDeChats, parecenCerrados, type EnEspera } from "@/lib/vigia/datos";
import { propuestasPendientes } from "@/lib/vigia/propuestas";
import { cuando } from "@/lib/vigia/tarjetas";
import { ajeno, AVISO_AJENO, enlaceChat, error, fechaYHora, limpio, marcaDeChat, ok, TOPE, type CtxConector, type Registrar } from "./comun";

/** Herramientas de sólo lectura del conector: nada de lo que hay acá escribe en la base. */

const SOLO_LEE = { readOnlyHint: true, openWorldHint: false } as const;
const HORA_MS = 3_600_000;
const MENSAJES = 40;
const LARGO_MENSAJE = 1000;

const abierta = (c: EnEspera, ahora: Date) => c.cierre !== null && c.cierre.getTime() > ahora.getTime();
const disponible = (c: EnEspera) => c.asignadoUserId === null && c.motivoPase === "EVENTO";

async function nombresDelEquipo(ctx: CtxConector): Promise<(userId: number | null) => string> {
  const personas = new Map((await personasDeLaBandeja(ctx.persona.workspaceId)).map((p) => [p.userId, p.nombre]));
  return (userId) => (userId === null ? "sin responsable" : ctx.persona.cuentasPropias.includes(userId) ? "tuyo" : (personas.get(userId) ?? "otra persona"));
}

function renglon(c: EnEspera, ahora: Date, de: (u: number | null) => string): string {
  const espera = textoDeEspera(Math.floor((ahora.getTime() - c.desde.getTime()) / 60_000));
  const quien = disponible(c) ? "disponible para el equipo" : de(c.asignadoUserId);
  const plazo = abierta(c, ahora) ? `se le puede escribir hasta ${cuando(c.cierre!, ahora)}` : "ya no se le puede escribir texto libre";
  return `- ${ajeno(c.nombre)} · ${espera} · ${quien} · ${plazo} · chat_id ${c.id}${c.resumen ? ` · ${ajeno(c.resumen)}` : ""}`;
}

const limite = z.number().int().min(1).max(TOPE).default(20).describe(`Cuántas filas (hasta ${TOPE})`);
const saltear = z.number().int().min(0).default(0).describe("Cuántas filas saltear, para ver las siguientes");
const tramo = (total: number, cuantos: number, desde: number) => (total > cuantos ? `, muestro de la ${desde + 1} a la ${Math.min(desde + cuantos, total)} (con saltear ves las demás)` : "");

export function registrarLectura(tool: Registrar, ctx: CtxConector): void {
  const { workspaceId, cuentasPropias } = ctx.persona;

  tool("que_necesita_atencion", {
    title: "Qué necesita atención",
    description: "El panorama de ahora: clientes que esperan respuesta (propios, del equipo y sin responsable), los que están por perderse, las respuestas para aprobar y los recordatorios vencidos. Empezá por acá cuando pregunten cómo viene el día.",
    inputSchema: {},
    annotations: SOLO_LEE,
  }, async () => {
    const ahora = ctx.ahora();
    const [chats, propuestas, recordatorios, de] = await Promise.all([
      chatsEnEspera(workspaceId, ahora),
      propuestasPendientes(workspaceId, cuentasPropias, ahora),
      prisma.fotofficeTask.findMany({
        where: { workspaceId, assigneeUserId: { in: cuentasPropias }, doneAt: null, noAplicaAt: null, origenKey: { startsWith: "recordatorio:" }, dueAt: { lte: ahora } },
        orderBy: { dueAt: "asc" }, take: TOPE, select: { title: true, dueAt: true },
      }),
      nombresDelEquipo(ctx),
    ]);
    const cerrados = await parecenCerrados(workspaceId, chats);
    const vivos = chats.filter((c) => abierta(c, ahora) && !cerrados.has(c.id));
    const mios = vivos.filter((c) => c.asignadoUserId !== null && cuentasPropias.includes(c.asignadoUserId));
    const libres = vivos.filter((c) => c.asignadoUserId === null);
    const porCerrar = vivos.filter((c) => c.cierre!.getTime() - ahora.getTime() <= 3 * HORA_MS);
    return ok([
      AVISO_AJENO, "",
      `Esperan respuesta y todavía se les puede escribir: ${vivos.length} (tuyos ${mios.length}, del equipo ${vivos.length - mios.length - libres.length}, sin responsable ${libres.length}).`,
      `Para llamar o contactar de nuevo, porque pasaron más de 24 horas: ${chats.filter((c) => !abierta(c, ahora) && !cerrados.has(c.id)).length} (ver personas_para_contactar).`,
      ...(cerrados.size > 0 ? [`Parecen cerrados y conviene revisar: ${cerrados.size} (ver chats_pendientes, parecen_cerrados).`] : []),
      `Respuestas listas para que las apruebes: ${propuestas.length}.`,
      ...(porCerrar.length > 0 ? ["", "Se pierden en menos de 3 horas:", ...porCerrar.slice(0, 10).map((c) => renglon(c, ahora, de))] : []),
      ...(mios.length > 0 ? ["", "Tuyos, primero el que más espera:", ...mios.slice(0, 10).map((c) => renglon(c, ahora, de))] : []),
      ...(recordatorios.length > 0 ? ["", "Recordatorios vencidos:", ...recordatorios.map((r) => `- ${limpio(r.title)} (${fechaYHora(r.dueAt!)})`)] : []),
    ].join("\n"));
  });

  tool("chats_pendientes", {
    title: "Chats que esperan respuesta",
    description: "Los clientes de WhatsApp e Instagram que esperan a una persona y a los que todavía se les puede escribir, primero el que más espera. Con «parecen_cerrados» trae los que el vigía entendió que sólo agradecían o saludaban, y por eso no avisó: conviene repasarlos.",
    inputSchema: { de: z.enum(["mios", "equipo", "sin_responsable", "todos", "parecen_cerrados"]).default("mios").describe("De quién son los chats"), limite, saltear },
    annotations: SOLO_LEE,
  }, async ({ de: filtro, limite: cuantos, saltear: desdeFila }) => {
    const ahora = ctx.ahora();
    const [chats, de] = await Promise.all([chatsEnEspera(workspaceId, ahora), nombresDelEquipo(ctx)]);
    const cerrados = await parecenCerrados(workspaceId, chats);
    const propio = (c: EnEspera) => c.asignadoUserId !== null && cuentasPropias.includes(c.asignadoUserId);
    const elegidos = filtro === "parecen_cerrados" ? chats.filter((c) => cerrados.has(c.id)) : chats.filter((c) => abierta(c, ahora) && !cerrados.has(c.id)).filter((c) =>
      filtro === "todos" ? true : filtro === "mios" ? propio(c) : filtro === "sin_responsable" ? c.asignadoUserId === null : c.asignadoUserId !== null && !propio(c));
    if (elegidos.length === 0) return ok("No hay nadie esperando respuesta en ese grupo.");
    return ok([AVISO_AJENO, "", `${elegidos.length} en espera${tramo(elegidos.length, cuantos, desdeFila)}:`, ...elegidos.slice(desdeFila, desdeFila + cuantos).map((c) => renglon(c, ahora, de))].join("\n"));
  });

  tool("personas_para_contactar", {
    title: "Personas para contactar",
    description: "Quiénes quedaron sin respuesta y ya no se les puede escribir texto libre por WhatsApp (pasaron 24 horas). Hay que llamarlos o escribirles desde el celular. Primero los más recientes.",
    inputSchema: { de: z.enum(["mios", "todos"]).default("todos").describe("De quién son"), dias: z.number().int().min(1).max(90).default(30).describe("Cuántos días para atrás mirar"), limite, saltear },
    annotations: SOLO_LEE,
  }, async ({ de: filtro, dias, limite: cuantos, saltear: desdeFila }) => {
    const ahora = ctx.ahora();
    const [chats, de] = await Promise.all([chatsEnEspera(workspaceId, ahora, { desde: new Date(ahora.getTime() - dias * 24 * HORA_MS) }), nombresDelEquipo(ctx)]);
    const cerrados = await parecenCerrados(workspaceId, chats);
    const elegidos = chats.filter((c) => !abierta(c, ahora) && !cerrados.has(c.id)).filter((c) => filtro === "todos" || (c.asignadoUserId !== null && cuentasPropias.includes(c.asignadoUserId))).reverse();
    if (elegidos.length === 0) return ok("No quedó nadie sin contactar en ese período.");
    const filas = elegidos.slice(desdeFila, desdeFila + cuantos);
    const telefonos = new Map((await prisma.fotofficeWaChat.findMany({ where: { workspaceId, canal: "WHATSAPP", id: { in: filas.map((c) => c.id) } }, select: { id: true, waId: true } })).map((c) => [c.id, `+${c.waId}`]));
    return ok([
      AVISO_AJENO, "", `${elegidos.length} para contactar${tramo(elegidos.length, cuantos, desdeFila)}:`,
      ...filas.map((c) => `- ${ajeno(c.nombre)} · ${telefonos.get(c.id) ?? "por Instagram"} · escribió por última vez el ${fechaYHora(c.ultimoEntranteEn!)} · ${de(c.asignadoUserId)} · chat_id ${c.id}${c.resumen ? ` · ${ajeno(c.resumen)}` : ""}`),
    ].join("\n"));
  });

  tool("ver_chat", {
    title: "Ver un chat",
    description: `Los últimos ${MENSAJES} mensajes de un chat, con las notas del equipo. Leelo siempre antes de proponer una respuesta.`,
    inputSchema: { chat_id: z.string().min(1).max(60) },
    annotations: SOLO_LEE,
  }, async ({ chat_id }) => {
    const ahora = ctx.ahora();
    const chat = await prisma.fotofficeWaChat.findFirst({
      where: { id: chat_id, workspaceId },
      select: { id: true, canal: true, waId: true, nombre: true, usuarioInstagram: true, clientId: true, estado: true, asignadoUserId: true, ultimoEntranteEn: true, ultimoMensajeEn: true },
    });
    if (!chat) return error("No encontré ese chat.");
    const [nombres, de, mensajes] = await Promise.all([
      nombresDeChats(workspaceId, [chat]),
      nombresDelEquipo(ctx),
      prisma.fotofficeWaMensaje.findMany({
        where: { workspaceId, chatId: chat.id }, orderBy: { createdAt: "desc" }, take: MENSAJES,
        select: { direccion: true, autor: true, tipo: true, texto: true, estadoEnvio: true, createdAt: true },
      }),
    ]);
    const cierre = chat.ultimoEntranteEn ? new Date(chat.ultimoEntranteEn.getTime() + 24 * HORA_MS) : null;
    const quien = (m: { direccion: string; autor: string }) =>
      m.direccion === "ENTRANTE" ? "Cliente" : m.direccion === "NOTA" ? "Nota interna" : m.direccion === "SISTEMA" ? "Sistema" : m.autor === "BOT" ? "Bot" : "Estudio";
    return ok([
      AVISO_AJENO, "",
      `Chat con ${ajeno(nombres.get(chat.id)!)} · ${chat.estado === "RESUELTO" ? "resuelto" : chat.estado === "BOT" ? "lo atiende el bot" : "lo atiende una persona"} · ${de(chat.asignadoUserId)}`,
      cierre && cierre.getTime() > ahora.getTime() ? `Se le puede escribir hasta ${cuando(cierre, ahora)}.` : "Pasaron más de 24 horas: no se le puede escribir texto libre, hay que llamarlo.",
      enlaceChat(chat.id),
      `Para proponer una respuesta, usá esta marca en visto: ${marcaDeChat(chat)}`, "",
      ...mensajes.reverse().map((m) => {
        const texto = (m.texto ?? "").slice(0, LARGO_MENSAJE) || `(${m.tipo.toLowerCase()})`;
        return `[${fechaYHora(m.createdAt)}] ${quien(m)}${m.estadoEnvio === "FALLO" ? " (no se pudo enviar)" : ""}: ${ajeno(texto)}`;
      }),
    ].join("\n"));
  });

  tool("ver_propuestas", {
    title: "Respuestas para aprobar",
    description: "Las respuestas preparadas que esperan la aprobación de la persona en Telegram o en «Mi día». Desde acá no se pueden aprobar ni enviar.",
    inputSchema: {},
    annotations: SOLO_LEE,
  }, async () => {
    const ahora = ctx.ahora();
    const p = await propuestasPendientes(workspaceId, cuentasPropias, ahora);
    if (p.length === 0) return ok("No hay respuestas para aprobar.");
    return ok([
      AVISO_AJENO, "", `${p.length} para aprobar en Telegram o en «Mi día»:`,
      ...p.map((x) => `- ${ajeno(x.cliente)} · se puede enviar hasta ${cuando(x.venceEn, ahora)}${x.faltanDatos ? " · falta completar lo que está entre corchetes" : ""} · chat_id ${x.chatId}\n  Respuesta: ${ajeno(x.texto)}`),
    ].join("\n"));
  });
}
