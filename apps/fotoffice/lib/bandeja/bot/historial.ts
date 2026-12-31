/**
 * Mensajes de un chat de la Bandeja → lo que ve el modelo. Módulo PURO.
 *
 * El chat ES la conversación (no hay `BotConversation`): lo del cliente va como `user` y todo lo
 * nuestro (bot, una persona del equipo, el celular) como `assistant`, para que el bot sepa qué ya
 * se le dijo. Los mensajes del sistema (tomas, devoluciones) no son parte de la charla, salvo la
 * propuesta del grupo de un punto («[el punto propone: …]»), que va como algo a responder.
 */

import { anuncioDeMedia, etiquetaDeAnuncio } from "../anuncio";
import { archivoDeMensaje } from "../archivo-de-mensaje";
import { medidasQueAlcanzan } from "../calidad";
import { esPropuestaDelPunto } from "../constantes";
import { esSticker } from "../sticker";

export type MensajeChat = { id?: string; direccion: string; autor: string; tipo: string; texto: string | null; media?: unknown; createdAt?: Date };
export type MensajeModelo = { role: "user" | "assistant"; content: string };
/** Una foto numerada del chat: su mensaje y cuándo llegó. */
export type FotoNumerada = { id: string; en: Date | null };

const SIN_TEXTO: Record<string, string> = {
  IMAGEN: "[el cliente mandó una foto]",
  AUDIO: "[el cliente mandó un audio]",
  DOCUMENTO: "[el cliente mandó un archivo]",
  VIDEO: "[el cliente mandó un video]",
  UBICACION: "[el cliente mandó una ubicación]",
};

/** Lo que ya se sabe del archivo bajado (etapa 2): resolución de las fotos, o que no se pudo guardar. */
function etiquetaDeArchivo(m: MensajeChat, ahora: Date | undefined): string | null {
  const a = archivoDeMensaje(m.tipo, m.media, ahora && m.createdAt ? { direccion: m.direccion, createdAt: m.createdAt, ahora } : undefined);
  if (!a) return null;
  if (a.estado === "GRANDE") return "[el cliente mandó un archivo de más de 100 MB que no se pudo guardar]";
  const esFoto = m.tipo === "IMAGEN" || (a.mime?.startsWith("image/") ?? false);
  if (a.estado === "FALLO") return esFoto ? "[el cliente mandó una foto pero no se pudo bajar: pedile que la reenvíe]" : "[el cliente mandó un archivo pero no se pudo bajar: pedile que lo reenvíe]";
  if (a.estado !== "LISTO" || !esFoto || !a.ancho || !a.alto) return null;
  const que = m.tipo === "IMAGEN" ? "una foto" : "la foto original (como documento)";
  const medidas = medidasQueAlcanzan(a.ancho, a.alto);
  const alcance = medidas.length > 0 ? `alcanza para imprimir hasta: ${medidas.join(", ")}` : "no alcanza para imprimir";
  return `[el cliente mandó ${que} de ${a.ancho}×${a.alto} px; ${alcance}]`;
}

/** Un sticker es una reacción, como un emoji: no es una foto ni se imprime. */
const STICKER = "[el cliente mandó un sticker: es una reacción, como un emoji, no una foto]";

/** Un audio ya pasado a texto (bot de fotógrafos), o que se intentó y no se pudo. null = sin intentar. */
function audioTranscripto(m: MensajeChat): string | null {
  if (m.tipo !== "AUDIO" || !m.media || typeof m.media !== "object") return null;
  const t = (m.media as { transcripcion?: unknown }).transcripcion;
  if (typeof t !== "string") return null;
  return t.trim() ? `[audio] ${t.trim()}` : "[el cliente mandó un audio que no se pudo escuchar: pedile que lo escriba]";
}

function textoDe(m: MensajeChat, ahora?: Date): string {
  const t = m.texto?.trim() ?? "";
  if (m.tipo === "TEXTO") return t;
  const audio = audioTranscripto(m);
  if (audio) return t ? `${audio} ${t}` : audio;
  if (esSticker(m.tipo, m.media)) return t ? `${STICKER} ${t}` : STICKER;
  const adjunto = etiquetaDeArchivo(m, ahora) ?? SIN_TEXTO[m.tipo] ?? "[el cliente mandó algo que no es texto]";
  return t ? `${adjunto} ${t}` : adjunto;
}

/** Más de esto sin mensajes y la charla empieza de nuevo (el bot no arrastra lo de otro día). */
const PAUSA_CHARLA_NUEVA_MS = 24 * 3_600_000;

/**
 * Sólo la charla actual: lo posterior al último "marcó el chat como resuelto" y a la última pausa
 * de más de 24 h. Así el bot no arrastra datos de pedidos o consultas viejas.
 */
export function charlaActual(mensajes: readonly MensajeChat[]): readonly MensajeChat[] {
  let desde = 0;
  for (let i = 0; i < mensajes.length; i++) {
    const m = mensajes[i];
    if ((m.direccion === "SISTEMA" || m.autor === "SISTEMA") && /como resuelto/i.test(m.texto ?? "")) desde = i + 1;
    const previo = i > 0 ? mensajes[i - 1].createdAt : undefined;
    if (previo && m.createdAt && m.createdAt.getTime() - previo.getTime() > PAUSA_CHARLA_NUEVA_MS) desde = Math.max(desde, i);
  }
  return mensajes.slice(desde);
}

/** Hasta cuándo una respuesta puede ser a lo último que le escribimos. */
const RESPUESTA_TARDIA_MS = 30 * 24 * 3_600_000;
const MAX_MENSAJE_ANTERIOR = 1_500;

/** Cuántos mensajes del chat lee el bot: con tantos, el primero puede ser del medio de una charla. */
export const MENSAJES_QUE_LEE = 60;

/**
 * Lo que le escribimos nosotros y el cliente está contestando, cuando el historial lo deja afuera
 * (siempre empieza con el cliente). Dos casos:
 * - la charla actual la abrimos nosotros (una propuesta, y contesta "dale" a los minutos);
 * - se lo escribimos justo antes de una pausa de más de 24 h y contesta después (`charlaActual` lo corta).
 * null si no hay, si el chat se marcó como resuelto en el medio, si lo último lo había escrito el
 * cliente, si pasaron más de 30 días o si no se leyó el principio de la charla.
 */
export function mensajeAnteriorALaPausa(mensajes: readonly MensajeChat[]): string | null {
  const actual = charlaActual(mensajes);
  const corte = mensajes.length - actual.length;
  const iCliente = actual.findIndex((m) => m.direccion === "ENTRANTE");
  const apertura = actual
    .slice(0, Math.max(iCliente, 0))
    .flatMap((m) => (m.direccion === "SALIENTE" && m.autor !== "SISTEMA" && m.texto?.trim() ? [m.texto.trim()] : []));
  if (apertura.length > 0) {
    return corte === 0 && mensajes.length >= MENSAJES_QUE_LEE ? null : apertura.join("\n").slice(-MAX_MENSAJE_ANTERIOR);
  }
  const primero = actual.find((m) => m.direccion === "ENTRANTE" || m.direccion === "SALIENTE");
  if (corte === 0 || primero?.direccion !== "ENTRANTE") return null;
  const partes: string[] = [];
  let proximo = primero.createdAt;
  for (let i = corte - 1; i >= 0; i--) {
    const m = mensajes[i];
    if (m.direccion === "SISTEMA" || m.autor === "SISTEMA") {
      if (/como resuelto/i.test(m.texto ?? "")) break;
      continue;
    }
    if (m.direccion === "NOTA") continue;
    if (m.direccion !== "SALIENTE" || !m.createdAt || !proximo) break;
    const salto = proximo.getTime() - m.createdAt.getTime();
    if (salto > (partes.length === 0 ? RESPUESTA_TARDIA_MS : PAUSA_CHARLA_NUEVA_MS)) break;
    const t = m.texto?.trim();
    if (t) partes.unshift(t);
    proximo = m.createdAt;
  }
  return partes.length > 0 ? partes.join("\n").slice(-MAX_MENSAJE_ANTERIOR) : null;
}

/**
 * `userText`: el bloque final del cliente (lo que hay que responder). `history`: lo anterior, que
 * siempre empieza con el cliente y alterna. `null` si lo último no es del cliente.
 */
export function historialParaElBot(
  mensajes: readonly MensajeChat[],
  max = 40,
  ahora?: Date,
): { history: MensajeModelo[]; userText: string; fotos: Map<number, FotoNumerada>; fotosBajando: number } | null {
  mensajes = charlaActual(mensajes);
  const bloques: MensajeModelo[] = [];
  // Las fotos que se pueden imprimir se numeran ("foto 1", "foto 2"…) para que el bot arme el pedido.
  const fotos = new Map<number, FotoNumerada>();
  let fotosBajando = 0;
  for (const m of mensajes) {
    if (esPropuestaDelPunto(m)) {
      // Lo que propone el grupo de un punto: algo a contestar, como si lo dijera el cliente.
      const ultimo = bloques.at(-1);
      const contenido = m.texto!.trim();
      if (ultimo && ultimo.role === "user") ultimo.content += `\n${contenido}`;
      else bloques.push({ role: "user", content: contenido });
      continue;
    }
    if (m.direccion === "SISTEMA" || m.direccion === "NOTA" || m.autor === "SISTEMA") continue;
    const role = m.direccion === "ENTRANTE" ? "user" : "assistant";
    let contenido = role === "user" ? textoDe(m, ahora) : m.texto?.trim();
    const anuncio = role === "user" ? anuncioDeMedia(m.media) : null;
    if (anuncio) contenido = contenido ? `${etiquetaDeAnuncio(anuncio)} ${contenido}` : etiquetaDeAnuncio(anuncio);
    const a = role === "user" && m.id && !esSticker(m.tipo, m.media) ? archivoDeMensaje(m.tipo, m.media) : null;
    const esFoto = a !== null && (m.tipo === "IMAGEN" || (a.mime?.startsWith("image/") ?? false));
    if (esFoto && a!.estado === "LISTO") {
      const n = fotos.size + 1;
      fotos.set(n, { id: m.id!, en: m.createdAt ?? null });
      contenido = `[foto ${n}] ${contenido}`;
    } else if (esFoto && a!.estado === "PENDIENTE") {
      fotosBajando++;
    }
    if (!contenido) continue;
    const ultimo = bloques.at(-1);
    if (ultimo && ultimo.role === role) ultimo.content += `\n${contenido}`;
    else bloques.push({ role, content: contenido });
  }
  const final = bloques.pop();
  if (!final || final.role !== "user") return null;

  let history = bloques.slice(-max);
  while (history.length > 0 && history[0].role !== "user") history = history.slice(1);
  return { history, userText: final.content, fotos, fotosBajando };
}
