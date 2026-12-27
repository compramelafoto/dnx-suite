import "server-only";
import { prisma } from "@repo/db";
import { chatDePersona } from "@/lib/agentes/canal";
import { MENSAJES_BANDEJA } from "@/lib/bandeja/acceso";
import { conexionLista, ctxDeConexion, delChatVinculado, mandarYRegistrar, telegramDe, urlDelChat, type DepsTelegramBandeja } from "@/lib/bandeja/telegram";
import { derivar, tomar } from "@/lib/bandeja/acciones";
import { detalleDeError } from "@/lib/bandeja/registro";
import { escapar } from "@/lib/bandeja/telegram-puro";
import { leerTokenTelegram } from "@/lib/integrations/telegram/credentials";
import { mandarMensaje, type DepsTelegramApi } from "@/lib/telegram/api";
import type { ConexionTelegram } from "@/lib/telegram/conexion";
import type { UpdateTelegram } from "@/lib/telegram/webhook";
import { nombresDeChats } from "./datos";
import { resolverPropuesta } from "./propuestas";
import { avisoPersona, botonAbrir, botonesAjena, botonesPropia, leerBotonVigia, lista, tarjetaAjena, tarjetaPropia, type DatosTarjeta, type RenglonDeLista } from "./tarjetas";
import { tieneHuecos } from "./textos";

/**
 * Los avisos del vigía por Telegram y sus botones. A Daniel le llegan por el bot de la institución
 * (se pueden contestar citando); al resto del equipo, por el bot de «Mi día». Nunca loguea textos.
 */

export type DepsVigiaTelegram = DepsTelegramBandeja & DepsTelegramApi;

/** Al dueño, sobre un chat suyo. Devuelve si salió. */
export async function mandarTarjetaPropia(workspaceId: string, p: DatosTarjeta & { chatId: string; propuestaId: string | null }, d: DepsVigiaTelegram = {}): Promise<boolean> {
  const l = await conexionLista(workspaceId, d);
  if (!l) return false;
  const teclado = botonesPropia({ propuestaId: p.propuestaId, chatId: p.chatId, faltanDatos: tieneHuecos(p.propuesta ?? ""), url: urlDelChat(d, p.chatId) });
  const messageId = await mandarYRegistrar(l.conexion, l.token, p.chatId, tarjetaPropia(p), teclado, d);
  if (!messageId) return false;
  if (p.propuestaId) {
    await prisma.fotofficePropuesta
      .update({ where: { id: p.propuestaId }, data: { telegramChatId: l.conexion.chatId, telegramMessageId: messageId } })
      .catch((e: unknown) => console.error("[vigia] no se pudo atar la tarjeta a su propuesta", detalleDeError(e)));
  }
  return true;
}

/** Al dueño, sobre un chat que no es suyo: sin «Enviar», para no sacárselo a nadie. */
export async function mandarAvisoAjeno(
  workspaceId: string, p: DatosTarjeta & { chatId: string; responsable: string | null; motivo: "CIERRE" | "SIN_TELEGRAM" }, d: DepsVigiaTelegram = {},
): Promise<boolean> {
  const l = await conexionLista(workspaceId, d);
  return l !== null && (await mandarYRegistrar(l.conexion, l.token, p.chatId, tarjetaAjena(p), botonesAjena(p.chatId, urlDelChat(d, p.chatId)), d)) !== null;
}

/** ¿Esta persona recibe avisos por su propio Telegram? */
export async function tieneTelegram(workspaceId: string, userId: number): Promise<boolean> {
  return (await chatDePersona(workspaceId, userId)) !== null;
}

async function aPersona(workspaceId: string, userId: number, html: string, teclado: Parameters<typeof mandarMensaje>[3], d: DepsVigiaTelegram): Promise<boolean> {
  const destino = await chatDePersona(workspaceId, userId);
  return destino !== null && (await mandarMensaje(destino.token, destino.chatId, html, teclado, d)).ok;
}

export async function mandarAvisoPersona(workspaceId: string, userId: number, p: DatosTarjeta & { chatId: string }, d: DepsVigiaTelegram = {}): Promise<boolean> {
  return aPersona(workspaceId, userId, avisoPersona(p), botonAbrir(urlDelChat(d, p.chatId)), d);
}

/** Un mensaje sin botones para el dueño (`userId` null) o para una persona del equipo. */
export async function mandarTexto(workspaceId: string, userId: number | null, html: string, d: DepsVigiaTelegram = {}): Promise<boolean> {
  if (userId !== null) return aPersona(workspaceId, userId, html, null, d);
  const l = await conexionLista(workspaceId, d);
  return l !== null && (await telegramDe(d).mandar(l.token, l.conexion.chatId!, html, null)) !== null;
}

export async function mandarLista(
  workspaceId: string, userId: number | null, items: readonly (Omit<RenglonDeLista, "url"> & { chatId: string })[], ahora: Date, d: DepsVigiaTelegram = {},
): Promise<boolean> {
  return mandarTexto(workspaceId, userId, lista(items.map((i) => ({ ...i, url: urlDelChat(d, i.chatId) })), ahora), d);
}

/** Le saca los botones a la tarjeta de una propuesta que se resolvió en otro lado (p. ej. en «Mi día»). */
export async function quitarBotones(workspaceId: string, propuestaId: string, d: DepsVigiaTelegram = {}): Promise<void> {
  try {
    const p = await prisma.fotofficePropuesta.findFirst({ where: { id: propuestaId, workspaceId }, select: { chatId: true, telegramChatId: true, telegramMessageId: true } });
    if (!p?.telegramChatId || !p.telegramMessageId || !p.chatId) return;
    const token = await (d.leerToken ?? leerTokenTelegram)(workspaceId);
    if (token) await telegramDe(d).botones(token, p.telegramChatId, p.telegramMessageId, botonAbrir(urlDelChat(d, p.chatId)));
  } catch (e) {
    console.error("[vigia] no se pudieron sacar los botones de una tarjeta", detalleDeError(e));
  }
}

async function nombreDelChat(workspaceId: string, chatId: string): Promise<string> {
  const chat = await prisma.fotofficeWaChat.findFirst({
    where: { id: chatId, workspaceId },
    select: { id: true, canal: true, waId: true, nombre: true, usuarioInstagram: true, clientId: true },
  });
  return chat ? ((await nombresDeChats(workspaceId, [chat])).get(chat.id) ?? "el cliente") : "el cliente";
}

/** Los botones `vg:…`. Devuelve false si el botón no es del vigía. NUNCA lanza. */
export async function atenderBotonVigia(conexion: ConexionTelegram, update: UpdateTelegram, d: DepsVigiaTelegram = {}): Promise<boolean> {
  if (update.tipo !== "BOTON") return false;
  const boton = leerBotonVigia(update.data);
  if (!boton) return false;
  const workspaceId = conexion.workspaceId;
  try {
    const token = await (d.leerToken ?? leerTokenTelegram)(workspaceId);
    if (!token) return true;
    const api = telegramDe(d);
    const contestar = (texto: string) => api.contestar(token, update.callbackId, texto);
    if (!delChatVinculado(conexion, update.chatId, update.deId) || conexion.connectedByUserId === null) {
      await contestar(MENSAJES_BANDEJA.sinPermiso);
      return true;
    }
    const userId = conexion.connectedByUserId;

    if (boton.accion === "c") {
      await contestar("Citá la tarjeta con el texto corregido y lo mando.");
      return true;
    }

    if (boton.accion === "p") {
      const ctx = await (d.ctxDe ?? ctxDeConexion)(conexion);
      const chat = ctx && (await prisma.fotofficeWaChat.findFirst({ where: { id: boton.id, workspaceId }, select: { id: true, asignadoUserId: true } }));
      if (!ctx || !chat) {
        await contestar(ctx ? MENSAJES_BANDEJA.noExiste : MENSAJES_BANDEJA.sinPermiso);
        return true;
      }
      const r = chat.asignadoUserId === null ? await (d.tomar ?? tomar)(ctx, chat.id) : await (d.derivar ?? derivar)(ctx, chat.id, userId);
      await contestar(r.ok ? "Ahora es tuyo. Citá la tarjeta para contestarle." : r.error);
      if (r.ok && update.messageId) await api.botones(token, conexion.chatId!, update.messageId, botonAbrir(urlDelChat(d, chat.id)));
      return true;
    }

    const p = await prisma.fotofficePropuesta.findFirst({ where: { id: boton.id, workspaceId }, select: { chatId: true } });
    const r = await resolverPropuesta({ workspaceId, userId, via: "TELEGRAM" }, boton.id, { tipo: boton.accion === "e" ? "ENVIAR" : "RECHAZAR" }, {
      ahora: d.ahora, responder: d.responder, ctxDe: d.ctxDeUsuario,
    });
    await contestar(r.texto);
    if (!p?.chatId) return true;
    const sigue = await prisma.fotofficePropuesta.findFirst({ where: { id: boton.id, estado: "PENDIENTE" }, select: { id: true } });
    if (!sigue) await quitarBotones(workspaceId, boton.id, d);
    if (boton.accion === "e") {
      const nombre = escapar(await nombreDelChat(workspaceId, p.chatId));
      const html = r.ok ? `✅ Enviado a ${nombre}${r.texto === "Enviado." ? "" : `\n${escapar(r.texto)}`}` : `⚠️ ${nombre}: ${escapar(r.texto)}`;
      await mandarYRegistrar(conexion, token, p.chatId, html, botonAbrir(urlDelChat(d, p.chatId)), d, update.messageId ?? undefined);
    }
    return true;
  } catch (e) {
    console.error("[vigia] no se pudo atender un botón", detalleDeError(e));
    return true;
  }
}
