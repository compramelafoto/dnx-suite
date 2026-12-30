import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@repo/db";
import { z } from "zod";
import { appUrl } from "@/lib/app-url";
import { derivar, resolver, responder, tomar } from "@/lib/bandeja/acciones";
import { ctxDeUsuario } from "@/lib/bandeja/ctx-de-usuario";
import { personasDeLaBandeja } from "@/lib/bandeja/equipo";
import { nombresDeChats } from "@/lib/vigia/datos";
import { crearPropuesta } from "@/lib/vigia/propuestas";
import { cierreDeVentana } from "@/lib/vigia/reglas";
import { cuando } from "@/lib/vigia/tarjetas";
import { mandarTarjetaPropia } from "@/lib/vigia/telegram";
import { tieneHuecos } from "@/lib/vigia/textos";
import { ajeno, error, hecho, limpio, marcaDeChat, ok, type CtxConector, type Registrar } from "./comun";
import { CAMBIA, CONFIRMAR, elegir, enDosPasos, LE_LLEGA_AL_CLIENTE, normal, PASOS } from "./pasos";

/**
 * Bandeja, cambios. Un mensaje a un cliente sale sólo en dos pasos: resumen con el texto exacto y el
 * «sí» de la persona. Quien recibe los avisos del vigía puede además dejarlo para aprobar en Telegram.
 */

const NO_EXISTE = "No encontré ese chat.";
const SIN_PERMISO = "Tu cuenta no puede cambiar chats de la Bandeja.";

const chatId = z.string().min(1).max(60).describe("El chat_id que devuelven las otras herramientas");

async function leerChat(workspaceId: string, id: string) {
  const chat = await prisma.fotofficeWaChat.findFirst({
    where: { id, workspaceId },
    select: { id: true, canal: true, waId: true, nombre: true, usuarioInstagram: true, clientId: true, estado: true, asignadoUserId: true, motivoPase: true, ultimoEntranteEn: true, ultimoMensajeEn: true },
  });
  if (!chat) return null;
  // El último mensaje entra en el código: cada cambio deja uno, así que un código usado no vuelve a servir.
  const ultimo = await prisma.fotofficeWaMensaje.findFirst({ where: { workspaceId, chatId: id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true } });
  return { chat, nombre: (await nombresDeChats(workspaceId, [chat])).get(id)!, antes: { estado: chat.estado, asignado: chat.asignadoUserId, ultimo: ultimo?.id ?? null } };
}

export function registrarCambios(tool: Registrar, ctx: CtxConector): void {
  const { workspaceId, cuentasPropias, userId, vigia } = ctx.persona;
  /** Se actúa con la cuenta propia que tiene el chat, así no cambia de manos. */
  const cuentaPara = (asignado: number | null) => (asignado !== null && cuentasPropias.includes(asignado) ? asignado : userId);

  tool("enviar_mensaje", {
    title: "Mandar un mensaje",
    description:
      "Le manda un mensaje a un cliente en un chat de la Bandeja (WhatsApp o Instagram). Sólo funciona si el cliente escribió en las últimas 24 horas. Antes leé el chat con ver_chat. No inventes precios, fechas ni disponibilidad: si falta un dato, preguntáselo a la persona." + PASOS,
    inputSchema: {
      chat_id: chatId,
      texto: z.string().trim().min(1).max(1500).describe("El mensaje, tal como le va a llegar al cliente"),
      visto: z.string().min(1).max(40).describe("La marca «visto» que devolvió ver_chat al leer este chat"),
      ...CONFIRMAR,
    },
    annotations: LE_LLEGA_AL_CLIENTE,
  }, async ({ chat_id, texto, visto, confirmar, codigo }) => {
    const ahora = ctx.ahora();
    const l = await leerChat(workspaceId, chat_id);
    if (!l) return error(NO_EXISTE);
    if (visto !== marcaDeChat(l.chat)) return error("No mandé nada: hubo mensajes nuevos desde que leíste el chat. Leelo de nuevo con ver_chat y fijate si la respuesta sigue sirviendo.");
    const cierre = cierreDeVentana(l.chat.ultimoEntranteEn);
    if (!cierre || cierre.getTime() <= ahora.getTime()) return error("Pasaron más de 24 horas desde que escribió: ya no se le puede mandar texto libre. Hay que llamarlo o escribirle desde el celular.");
    if (tieneHuecos(texto)) return error("Falta completar lo que está entre corchetes. Preguntáselo a la persona antes de mandarlo.");
    return enDosPasos(ctx, "enviar_mensaje", { confirmar, codigo }, {
      datos: { chat_id, texto }, antes: l.antes,
      resumen: `Mandarle este mensaje a ${ajeno(l.nombre)} por ${l.chat.canal === "INSTAGRAM" ? "Instagram" : "WhatsApp"}:\n${texto}`,
      hacer: async (cod) => {
        const quien = await ctxDeUsuario(workspaceId, cuentaPara(l.chat.asignadoUserId));
        if (!quien) return error(SIN_PERMISO);
        // La clave sale del código: repetir la confirmación no lo manda dos veces.
        const r = await responder(quien, chat_id, texto, `claude-${createHash("sha256").update(cod).digest("hex").slice(0, 32)}`, { ahora });
        if (!r.ok) return error(`No se mandó: ${r.error}`);
        const registro = `Mensaje a ${limpio(l.nombre)}: ${limpio(texto).slice(0, 300)}`;
        if (r.estadoEnvio === "FALLO") return { ...hecho("NO le llegó: el envío falló. Quedó en el chat marcado como no enviado.", `${registro} (falló)`), isError: true };
        if (r.estadoEnvio === "SIMULADO") return hecho("Quedó en el chat, pero no salió: la conexión con WhatsApp está en modo de prueba.", `${registro} (simulado)`);
        if (r.estadoEnvio === "PENDIENTE") return hecho("El mensaje está saliendo. Fijate en el chat si llegó antes de decir que se envió.", `${registro} (saliendo)`);
        return hecho(["Listo: se lo mandé.", ...(r.aviso ? [r.aviso] : [])].join(" "), registro);
      },
    });
  });

  tool("pasar_chat", {
    title: "Pasar un chat",
    description: "Le pasa un chat a una persona del equipo, o a vos («yo»)." + PASOS,
    inputSchema: { chat_id: chatId, a: z.string().trim().min(2).max(60).describe("El nombre de la persona, o «yo»"), ...CONFIRMAR },
    annotations: CAMBIA,
  }, async ({ chat_id, a, confirmar, codigo }) => {
    const l = await leerChat(workspaceId, chat_id);
    if (!l) return error(NO_EXISTE);
    const equipo = (await personasDeLaBandeja(workspaceId)).filter((p) => p.puedeOperar);
    const propia = equipo.find((p) => p.userId === cuentaPara(l.chat.asignadoUserId));
    const e = normal(a) === "yo" && propia ? { ok: true as const, valor: propia } : elegir(equipo, a, "a la persona");
    if (!e.ok) return error(e.error);
    const destino = e.valor;
    if (l.chat.asignadoUserId === destino.userId && l.chat.estado === "HUMANO") return ok(`Ese chat ya lo tiene ${destino.nombre}. No cambié nada.`);
    const paraMi = destino.userId === cuentaPara(l.chat.asignadoUserId);
    return enDosPasos(ctx, "pasar_chat", { confirmar, codigo }, {
      datos: { chat_id, destino: destino.userId }, antes: l.antes,
      resumen: paraMi ? `Tomar el chat con ${ajeno(l.nombre)}. Si es una consulta de «Disponibles», queda como venta tuya.` : `Pasar el chat con ${ajeno(l.nombre)} a ${destino.nombre}.`,
      hacer: async () => {
        const quien = await ctxDeUsuario(workspaceId, cuentaPara(l.chat.asignadoUserId));
        if (!quien) return error(SIN_PERMISO);
        // Tomarlo no es lo mismo que pasárselo: una consulta de «Disponibles» queda como venta de quien la toma.
        const r = paraMi ? await tomar(quien, chat_id, { ahora: ctx.ahora() }) : await derivar(quien, chat_id, destino.userId, { ahora: ctx.ahora() });
        return r.ok ? hecho(`Listo: ahora lo tiene ${destino.nombre}.`, `Chat con ${limpio(l.nombre)} pasado a ${destino.nombre}`) : error(`No se pudo: ${r.error}`);
      },
    });
  });

  tool("marcar_resuelto", {
    title: "Marcar un chat como resuelto",
    description: "Cierra un chat que no necesita respuesta. Si el cliente vuelve a escribir, se reabre solo." + PASOS,
    inputSchema: { chat_id: chatId, ...CONFIRMAR },
    annotations: CAMBIA,
  }, async ({ chat_id, confirmar, codigo }) => {
    const l = await leerChat(workspaceId, chat_id);
    if (!l) return error(NO_EXISTE);
    if (l.chat.estado === "RESUELTO") return ok("Ese chat ya estaba resuelto. No cambié nada.");
    return enDosPasos(ctx, "marcar_resuelto", { confirmar, codigo }, {
      datos: { chat_id }, antes: l.antes,
      resumen: `Marcar como resuelto el chat con ${ajeno(l.nombre)}. No se le manda nada al cliente.`,
      hacer: async () => {
        const quien = await ctxDeUsuario(workspaceId, cuentaPara(l.chat.asignadoUserId));
        if (!quien) return error(SIN_PERMISO);
        const r = await resolver(quien, chat_id, { ahora: ctx.ahora() });
        return r.ok ? hecho("Listo: quedó resuelto.", `Chat con ${limpio(l.nombre)} marcado como resuelto`) : error(`No se pudo: ${r.error}`);
      },
    });
  });

  // Queda para aprobar en el Telegram y el «Mi día» de quien recibe los avisos del vigía.
  if (!vigia) return;

  tool("proponer_respuesta", {
    title: "Proponer una respuesta",
    description:
      "Deja preparada una respuesta para un cliente, para revisarla después desde el celular. NO la envía (para mandarla ahora está enviar_mensaje): le llega a la persona por Telegram y a «Mi día», y sale sólo si ahí la aprueba. Reemplaza la que hubiera pendiente en ese chat. Antes leé el chat con ver_chat. No inventes precios, fechas ni disponibilidad: si falta un dato, dejalo entre corchetes, por ejemplo [precio].",
    inputSchema: {
      chat_id: chatId,
      texto: z.string().trim().min(1).max(1500).describe("El mensaje para el cliente"),
      visto: z.string().min(1).max(40).describe("La marca «visto» que devolvió ver_chat al leer este chat"),
    },
    annotations: CAMBIA,
  }, async ({ chat_id, texto, visto }) => {
    const ahora = ctx.ahora();
    const l = await leerChat(workspaceId, chat_id);
    if (!l) return error(NO_EXISTE);
    const VIEJA = "No la preparé: hubo mensajes nuevos desde que leíste el chat. Leelo de nuevo con ver_chat y fijate si la respuesta sigue sirviendo.";
    if (visto !== marcaDeChat(l.chat)) return error(VIEJA);
    const r = await crearPropuesta({ workspaceId, chatId: chat_id, texto, userId: cuentaPara(l.chat.asignadoUserId), origen: "CLAUDE", pedidaPorUserId: userId, visto: l.chat, ahora });
    if (!r.ok) return error(r.cambio ? VIEJA : `No la preparé: ${r.error}`);
    const cierre = cierreDeVentana(l.chat.ultimoEntranteEn);
    const salio = await mandarTarjetaPropia(workspaceId, {
      chatId: chat_id, propuestaId: r.id, nombre: l.nombre, desde: l.chat.ultimoEntranteEn!, cierre, ahora, resumen: null, propuesta: texto, tipo: "ESPERA",
    }).catch(() => false);
    return hecho([
      `Quedó lista para que la apruebes ${salio ? "en Telegram o en «Mi día»" : "en «Mi día» (no pudimos avisarte por Telegram)"}. Todavía no se envió nada.`,
      ...(tieneHuecos(texto) ? ["Falta completar lo que está entre corchetes: hay que corregirla antes de enviarla."] : []),
      ...(cierre ? [`Se puede enviar hasta ${cuando(cierre, ahora)}.`] : []),
      `${appUrl()}/mi-dia`,
    ].join("\n"), `Respuesta para aprobar a ${limpio(l.nombre)}`);
  });
}
