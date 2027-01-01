import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Lo que llega al webhook de Telegram, verificado y leído. Módulo PURO (sólo `node:crypto`).
 *
 * - El secreto: lo elegimos nosotros al registrar el webhook (`secret_token` de setWebhook) y
 *   Telegram lo manda en cada aviso en `X-Telegram-Bot-Api-Secret-Token`. Se guarda sólo su SHA-256
 *   y se compara en tiempo constante.
 * - Interesan cuatro cosas: `/start <código>` en un chat privado (vincular el chat de Daniel), el
 *   toque de un botón (`callback_query`), un texto que RESPONDE a un mensaje del bot
 *   (`reply_to_message`, lo usa el canal de agentes para las correcciones) y otro comando
 *   (`/falta sobres`, lo usa el canal de agentes). Todo lo demás se confirma con 200 y se ignora.
 *   El webhook de presupuestos no atiende los comandos.
 */

export const ENCABEZADO_SECRETO = "x-telegram-bot-api-secret-token";

/** Secreto nuevo para setWebhook: 64 caracteres hex (Telegram admite A-Z, a-z, 0-9, _ y -). */
export function secretoNuevo(): string {
  return randomBytes(32).toString("hex");
}

export function hashDeSecreto(secreto: string): string {
  return createHash("sha256").update(secreto, "utf8").digest("hex");
}

/** ¿El encabezado trae el secreto cuyo hash guardamos? Sin encabezado o sin hash, no. */
export function secretoValido(encabezado: string | null | undefined, hashGuardado: string | null | undefined): boolean {
  if (!encabezado || !hashGuardado || encabezado.length > 256) return false;
  const a = Buffer.from(hashDeSecreto(encabezado), "hex");
  const b = Buffer.from(hashGuardado, "hex");
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

/** Código de vínculo: 10 caracteres sin letras que se confundan (va en el enlace t.me/<bot>?start=…). */
export function codigoDeVinculo(): string {
  const letras = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(10);
  return Array.from(bytes, (b) => letras[b % letras.length]).join("");
}

export type UpdateTelegram =
  | { tipo: "START"; chatId: string; chatPrivado: boolean; codigo: string | null; nombre: string | null }
  /** `nombre`: el de Telegram de quien tocó el botón, si lo tiene (sólo viene cuando hay nombre). */
  | { tipo: "BOTON"; callbackId: string; chatId: string | null; deId: string; messageId: string | null; data: string; nombre?: string }
  | { tipo: "RESPUESTA"; chatId: string; chatPrivado: boolean; deId: string | null; messageId: string | null; respondeA: string; texto: string }
  /** Un comando que no es `/start`: `comando` en minúsculas y sin «/» ni «@bot»; `argumento`, lo que sigue (puede ser ""). */
  | { tipo: "COMANDO"; comando: string; argumento: string; chatId: string; deId: string | null; messageId: string | null }
  /** Sólo con `{ bandeja: true }`: citó un mensaje del bot con algo que no es texto (foto, audio, sticker). */
  | { tipo: "RESPUESTA_NO_TEXTO"; chatId: string; deId: string | null; respondeA: string }
  | { tipo: "OTRO" };

/** Tope del argumento de un comando (lo que sigue a `/falta`). */
export const MAX_ARGUMENTO_COMANDO = 200;

/** Tope del texto de una respuesta para la Bandeja: lo que admite WhatsApp. */
export const MAX_TEXTO_RESPUESTA_BANDEJA = 4096;

/** Tope del texto de una respuesta (Telegram admite 4096; una corrección no necesita más). */
export const MAX_TEXTO_RESPUESTA = 2000;

const objeto = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
/** «Nombre Apellido» de un usuario de Telegram (hasta 80 caracteres), o null. */
const nombreDe = (de: Record<string, unknown> | null): string | null =>
  [de?.first_name, de?.last_name].filter((x): x is string => typeof x === "string" && x.trim() !== "").join(" ").slice(0, 80) || null;
const id = (v: unknown): string | null => (typeof v === "number" && Number.isFinite(v) ? String(v) : typeof v === "string" && /^-?\d{1,20}$/.test(v) ? v : null);

/**
 * `bandeja`: el bot de la institución también recibe respuestas para la Bandeja de WhatsApp, que
 * van al cliente tal cual: se admiten hasta 4096 caracteres, textos que empiezan con «/» y se avisa
 * cuando la cita no es texto. Sin la opción (canal de agentes) todo queda como antes.
 */
export function leerUpdate(payload: unknown, opciones: { bandeja?: boolean } = {}): UpdateTelegram {
  const u = objeto(payload);
  if (!u) return { tipo: "OTRO" };

  const cb = objeto(u.callback_query);
  if (cb) {
    const de = objeto(cb.from);
    const mensaje = objeto(cb.message);
    const chat = objeto(mensaje?.chat);
    const callbackId = typeof cb.id === "string" && cb.id.length <= 100 ? cb.id : null;
    const deId = id(de?.id);
    const data = typeof cb.data === "string" && cb.data.length <= 64 ? cb.data : null;
    if (!callbackId || !deId || !data) return { tipo: "OTRO" };
    const nombre = nombreDe(de);
    return { tipo: "BOTON", callbackId, chatId: id(chat?.id), deId, messageId: id(mensaje?.message_id), data, ...(nombre ? { nombre } : {}) };
  }

  const m = objeto(u.message);
  const chat = objeto(m?.chat);
  const texto = typeof m?.text === "string" ? m.text.trim() : "";
  const chatId = id(chat?.id);
  if (!m || !chatId) return { tipo: "OTRO" };
  const start = /^\/start(?:@\w+)?(?:\s+([A-Za-z0-9_-]{1,64}))?$/.exec(texto);
  const de = objeto(m.from);
  if (!start) {
    // Texto que responde a otro mensaje (no un comando): una corrección para el canal de agentes.
    const respondeA = id(objeto(m.reply_to_message)?.message_id);
    if (opciones.bandeja && respondeA && typeof m.text !== "string") return { tipo: "RESPUESTA_NO_TEXTO", chatId, deId: id(de?.id), respondeA };
    // Un comando (`/falta sobres`). En la Bandeja, lo que cita un mensaje va al cliente tal cual.
    const comando = /^\/([A-Za-z][A-Za-z0-9_]{0,31})(?:@\w+)?(?:\s+([\s\S]*))?$/.exec(texto);
    if (comando && !(opciones.bandeja && respondeA)) {
      return {
        tipo: "COMANDO",
        comando: comando[1]!.toLowerCase(),
        argumento: (comando[2] ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_ARGUMENTO_COMANDO),
        chatId,
        deId: id(de?.id),
        messageId: id(m.message_id),
      };
    }
    if (!respondeA || !texto || (texto.startsWith("/") && !opciones.bandeja)) return { tipo: "OTRO" };
    return {
      tipo: "RESPUESTA",
      chatId,
      chatPrivado: chat?.type === "private",
      deId: id(de?.id),
      messageId: id(m.message_id),
      respondeA,
      texto: texto.slice(0, opciones.bandeja ? MAX_TEXTO_RESPUESTA_BANDEJA : MAX_TEXTO_RESPUESTA),
    };
  }
  // En un grupo, el nombre que importa es el del grupo (el que se muestra en el punto de recepción),
  // no el de quien tocó el enlace.
  const chatPrivado = chat?.type === "private";
  const titulo = typeof chat?.title === "string" ? chat.title.trim().slice(0, 120) : "";
  const nombre = !chatPrivado && titulo ? titulo : nombreDe(de);
  return { tipo: "START", chatId, chatPrivado, codigo: start[1] ?? null, nombre };
}

/** `callback_data` de "Aprobar y enviar": "ap:<id de la aprobación>". */
export const PREFIJO_APROBAR = "ap:";

export function datoDeAprobar(aprobacionId: string): string {
  return `${PREFIJO_APROBAR}${aprobacionId}`;
}

export function aprobacionDelBoton(data: string): string | null {
  if (!data.startsWith(PREFIJO_APROBAR)) return null;
  const resto = data.slice(PREFIJO_APROBAR.length);
  return /^[a-z0-9]{8,40}$/i.test(resto) ? resto : null;
}
