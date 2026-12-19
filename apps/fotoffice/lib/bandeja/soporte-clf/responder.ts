import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { flujoDeArchivo } from "@/lib/carpetas/almacen";
import { reportarIncidente } from "@/lib/dnx-bot/incidentes";
import { plataformaDe } from "@/lib/dnx-bot/config";
import type { enviarTexto } from "../envio";
import { enviarComoBot, pasarAPersona } from "../bot/envio-bot";
import { historialParaElBot } from "../bot/historial";
import { audiosParaTranscribir, imagenesDelBloque, MAX_BYTES_IMAGEN, type MensajeConId } from "./bloque";
import { pedirRespuestaAClf, type CuerpoTurno, type RespuestaClf } from "./clf";
import type { ConfigSoporteClf } from "./config";
import { MAX_BYTES_AUDIO, transcribirAudio } from "./transcribir";

/**
 * Un turno del bot de fotógrafos (etapa 1, sólo lectura). Lo llama `responderConBot` cuando el chat
 * es del espacio del número de Daniel y el contacto es un fotógrafo marcado. Pasa los audios a
 * texto, junta las capturas y le pide la respuesta a CLF. Si algo falla, el fotógrafo recibe el
 * «Dejame chequearlo…», el chat pasa a Daniel y le llega el aviso por Telegram. Nunca lanza.
 */

export const TEXTO_SI_FALLA_SOPORTE = "Gracias por escribir. Dejame chequearlo y te confirmo en un ratito.";
/** Lo que el bot de fotógrafos mira de la charla (WhatsApp junta muchos mensajes cortos). */
const MENSAJES_LEIDOS = 60;
const MAX_HISTORIAL = 20;

export type DepsSoporte = {
  pedir?: (cuerpo: CuerpoTurno) => Promise<RespuestaClf>;
  transcribir?: (audio: Buffer, mime: string) => Promise<string | null>;
  leerArchivo?: (clave: string, maxBytes: number) => Promise<Buffer | null>;
  enviar?: typeof enviarTexto;
  avisarDerivacion?: (workspaceId: string, chatId: string, quien: { userId: number | null; nombre: string | null }) => Promise<void>;
};

export type SalidaSoporte = "respondio" | "derivo" | "nada";

/** El archivo guardado en R2, o null si no está o pasa del tamaño. */
async function leerDeR2(clave: string, maxBytes: number): Promise<Buffer | null> {
  const flujo = await flujoDeArchivo(clave);
  if (!flujo) return null;
  const partes: Buffer[] = [];
  let total = 0;
  for await (const parte of flujo) {
    total += parte.length;
    if (total > maxBytes) return null;
    partes.push(Buffer.from(parte));
  }
  return Buffer.concat(partes);
}

async function leerMensajes(chatId: string, workspaceId: string): Promise<MensajeConId[]> {
  const filas = (await prisma.fotofficeWaMensaje.findMany({
    where: { chatId, workspaceId },
    orderBy: { createdAt: "desc" },
    take: MENSAJES_LEIDOS,
    select: { id: true, direccion: true, autor: true, tipo: true, texto: true, media: true, createdAt: true },
  })) as MensajeConId[];
  return filas.reverse();
}

export async function responderSoporteClf(p: {
  chat: { id: string; workspaceId: string; nombre: string | null };
  userId: number;
  ultimoMensajeId: string;
  ahora: () => Date;
  cfg: ConfigSoporteClf;
  deps?: DepsSoporte;
}): Promise<SalidaSoporte> {
  const d = p.deps ?? {};
  const { id: chatId, workspaceId } = p.chat;
  const leer = d.leerArchivo ?? leerDeR2;

  // 1. Los audios se pasan a texto una sola vez: queda guardado en el mensaje (columna `media`).
  let mensajes = await leerMensajes(chatId, workspaceId);
  const audios = audiosParaTranscribir(mensajes);
  for (const a of audios) {
    const cuerpo = await leer(a.clave, MAX_BYTES_AUDIO).catch(() => null);
    const texto = cuerpo ? await (d.transcribir ?? transcribirAudio)(cuerpo, a.mime).catch(() => null) : null;
    await prisma.fotofficeWaMensaje
      .update({ where: { id: a.id }, data: { media: { ...a.media, transcripcion: texto ?? "" } as Prisma.InputJsonObject } })
      .catch(() => undefined);
  }
  if (audios.length > 0) mensajes = await leerMensajes(chatId, workspaceId);

  const h = historialParaElBot(mensajes, MAX_HISTORIAL, p.ahora());
  if (!h) return "nada";

  // 2. Las capturas del último bloque van como imágenes para que el modelo las mire.
  const imagenes: { mime: string; base64: string }[] = [];
  for (const i of imagenesDelBloque(mensajes)) {
    const cuerpo = await leer(i.clave, MAX_BYTES_IMAGEN).catch(() => null);
    if (cuerpo) imagenes.push({ mime: i.mime, base64: cuerpo.toString("base64") });
  }

  // 3. CLF contesta con los datos de ese fotógrafo.
  const r = await (d.pedir ?? ((c: CuerpoTurno) => pedirRespuestaAClf(p.cfg, c)))({
    userId: p.userId,
    history: h.history,
    userText: h.userText,
    ...(imagenes.length > 0 ? { imagenes } : {}),
  });

  const avisar = async () => {
    const fn = d.avisarDerivacion ?? (await import("../telegram")).avisarDerivacion;
    await fn(workspaceId, chatId, { userId: null, nombre: "Bot de fotógrafos" }).catch(() => undefined);
  };

  if (!r.ok) {
    await reportarIncidente({
      plataforma: plataformaDe(workspaceId), area: "whatsapp", codigo: `fotografos_${r.motivo}`, ids: { chatId }, detalle: r.detalle ?? r.motivo, urgente: false,
    }).catch(() => undefined);
    const salida = await enviarComoBot(workspaceId, chatId, TEXTO_SI_FALLA_SOPORTE, { ultimoMensajeId: p.ultimoMensajeId }, { ahora: p.ahora(), enviar: d.enviar });
    if (salida === "omitido") return "nada";
    await pasarAPersona(workspaceId, chatId, `el bot de fotógrafos no pudo responder (${r.motivo})`, p.ahora());
    await avisar();
    return "derivo";
  }

  const salida = await enviarComoBot(workspaceId, chatId, r.texto, { ultimoMensajeId: p.ultimoMensajeId }, { ahora: p.ahora(), enviar: d.enviar });
  if (salida === "omitido") return "nada";
  if (r.avisarADaniel) {
    await pasarAPersona(workspaceId, chatId, r.avisarADaniel, p.ahora());
    await avisar();
    return "derivo";
  }
  return "respondio";
}
