import "server-only";
import { agentesVigentesEn } from "@/lib/mi-dia/ajustes";
import { nombreDe } from "@/lib/mi-dia/nombre";
import { vincularPersona } from "@/lib/mi-dia/telegram";
import { editarMensaje } from "@/lib/telegram/api";
import type { UpdateTelegram } from "@/lib/telegram/webhook";
import {
  cambiarBotones,
  contestarBoton,
  mandarMensaje,
  mensajeRegistrado,
  personaDelChat,
  responsableVigente,
  tokenAgentes,
  vincularChatAgentes,
  type DepsCanal,
} from "./canal";
import { esDelChatVinculado, type CanalAgentes } from "./canal-reglas";
import { agenteDelBoton, type Agente } from "./catalogo";
import { resolverCobranza } from "./cobranzas/resolver";
import { espacioDeLosAgentes } from "./espacio";
import {
  corregirPropuesta,
  corregirPropuestaPorId,
  correrPeriodista,
  descartarPropuesta,
  publicarPropuesta,
  type DepsPeriodista,
  type ResultadoAccion,
} from "./periodista/flujo";
import { escaparHtml, leerBoton } from "./periodista/mensaje";
import { resolverSaludo } from "./saludos/resolver";
import { resolverSeguimiento } from "./seguimiento/resolver";
import { deshacerAjuste } from "./stock/conteo-servidor";
import { MAX_TEXTO_FALTANTE } from "./stock/faltantes";
import { anotarFaltante, cambiarMotivoFaltante, candidatos, elegirProductoFaltante, faltanteDelEspacio } from "./stock/faltantes-servidor";
import { idDeRefCompra, leerBotonCompra, TEXTOS_COMPRA } from "./stock/mensaje";
import { resolverCompra } from "./stock/resolver";
import {
  botonesDeMotivo,
  botonesDeProducto,
  COMANDO_FALTA,
  confirmacionFalta,
  leerBotonFalta,
  puedeCambiarFaltante,
  responderFalta,
  TEXTOS_FALTA,
  type BotonFalta,
} from "./stock/telegram";
import { leerBotonVendedor } from "./vendedor/botones";
import { corregirVendedor, corregirVendedorPorId, esMensajeDelVendedor, procesarBotonVendedor, type DepsModelos } from "./vendedor/modelos";

/**
 * Lo que hace el webhook del canal de agentes con cada aviso ya verificado:
 * - `/start <código>` → si el código es de una persona («Mi día»), vincula su chat privado; si no,
 *   vincula el chat del canal (sólo con el código vigente), como siempre;
 * - un botón de una propuesta del Periodista (`pe:`), del Vendedor (`ve:`), de Saludos (`sa:`), de
 *   Cobranzas (`co:`) o de Seguimiento de consultas (`sc:`);
 * - un texto que responde a un mensaje → corrección de lo que ese mensaje propuso;
 * - `/falta <qué>` → anota que algo falta (agente de Stock), y sus botones (`st:fm`, `st:fp`,
 *   `st:fn`) los puede tocar quien lo anotó o Daniel. Sólo con los agentes vigentes en el espacio;
 * - `st:u:<renglonId>` → deshace el ajuste de una diferencia grande del conteo semanal. Sólo Daniel.
 * - `st:a:<id>` / `st:d:<id>` → aprueba o descarta la propuesta de compra; la respuesta de Daniel al
 *   mensaje de la compra la corrige (vuelve a Sabi con su nota). Sólo Daniel.
 *
 * Quién puede: el chat de Daniel (el vinculado al canal), todo, como siempre; el chat privado de
 * una persona del equipo, con el interruptor encendido, sólo lo del agente del que hoy es
 * responsable (si no, «Esto ya no está a tu cargo.»; en Seguimiento cada propuesta tiene su dueña y
 * eso lo comprueba su resolver); su respuesta a un mensaje que no es de un
 * agente (p. ej. al resumen de «Mi día») se ignora. A cualquier otro chat, silencio. Toda respuesta
 * va al chat que escribió. Nunca lanza.
 */

/** Lo que hace el agente de Saludos (`saludos/resolver.ts`); las pruebas pueden inyectar otro. */
export type ResolverSaludo = (
  id: string,
  accion: "APROBAR" | "CORREGIR" | "DESCARTAR",
  d: { userId: number | null; pedido?: string },
  deps?: { chat?: { token: string; chatId: string }; destino?: () => Promise<{ token: string; chatId: string } | null> },
) => Promise<{ ok: boolean; texto: string; abrir?: string }>;

/** Lo que hace el agente de Cobranzas (`cobranzas/resolver.ts`); las pruebas pueden inyectar otro. */
export type ResolverCobranza = (
  id: string,
  accion: "APROBAR" | "CORREGIR" | "DESCARTAR",
  d: { userId: number | null; pedido?: string },
  deps?: { chat?: { token: string; chatId: string }; destino?: () => Promise<{ token: string; chatId: string } | null> },
) => Promise<{ ok: boolean; texto: string; copiar?: string }>;

export type DepsWebhookAgentes = DepsCanal & {
  periodista?: DepsPeriodista;
  correr?: typeof correrPeriodista;
  publicar?: typeof publicarPropuesta;
  descartar?: typeof descartarPropuesta;
  corregir?: typeof corregirPropuesta;
  corregirPorId?: typeof corregirPropuestaPorId;
  vincular?: typeof vincularChatAgentes;
  vincularPersona?: typeof vincularPersona;
  vendedor?: {
    boton?: typeof procesarBotonVendedor;
    corregir?: typeof corregirVendedor;
    corregirPorId?: typeof corregirVendedorPorId;
    esDelVendedor?: typeof esMensajeDelVendedor;
    modelos?: DepsModelos;
  };
  saludos?: { resolver?: ResolverSaludo };
  cobranzas?: { resolver?: ResolverCobranza };
  seguimiento?: { resolver?: typeof resolverSeguimiento };
  stock?: { deshacer?: typeof deshacerAjuste; compra?: typeof resolverCompra };
};

export const TEXTOS_WEBHOOK_AGENTES = {
  noEsTuyo: "Esto ya no está a tu cargo.",
  sinRegistro: "No encontré esa propuesta.",
  noEntendi: "No entendí ese botón.",
} as const;

/** Daniel (el chat del canal) o una persona del equipo desde su chat privado vinculado. */
type Quien = { esDaniel: true; userId: null } | { esDaniel: false; userId: number; workspaceId: string };

type Chat = { token: string; chatId: string };

/** Si falla (p. ej. la tabla de «Mi día» todavía no existe en esa base), el canal de agentes sigue como antes. */
async function intentarPersona(update: Extract<UpdateTelegram, { tipo: "START" }>, token: string, deps: DepsWebhookAgentes): Promise<boolean> {
  try {
    const ahora = (deps.ahora ?? (() => new Date()))();
    return await (deps.vincularPersona ?? vincularPersona)(
      { chatId: update.chatId, chatPrivado: update.chatPrivado, codigo: update.codigo, chatNombre: update.nombre },
      ahora,
      { ...deps, token },
    );
  } catch {
    console.error("[agentes] no se pudo vincular el Telegram de una persona", { codigo: "INTERNO" });
    return false;
  }
}

/** Si no se puede saber (p. ej. falta la tabla del Vendedor), la respuesta sigue yendo al Periodista. */
async function esDelVendedor(messageId: string, deps: DepsWebhookAgentes): Promise<boolean> {
  try {
    return await (deps.vendedor?.esDelVendedor ?? esMensajeDelVendedor)(messageId);
  } catch {
    return false;
  }
}

async function quienEscribe(canal: CanalAgentes, chatId: string | null, deId: string | null): Promise<Quien | null> {
  if (esDelChatVinculado(canal, chatId, deId)) return { esDaniel: true, userId: null };
  // Una persona escribe desde su chat privado: el chat es ella.
  if (!chatId || deId !== chatId) return null;
  try {
    const p = await personaDelChat(chatId);
    // Con los agentes con responsable apagados (o «Mi día» apagado), el chat de una persona sólo
    // recibe su resumen de «Mi día»: silencio, como siempre.
    if (!p || !(await agentesVigentesEn(p.workspaceId))) return null;
    return { esDaniel: false, ...p };
  } catch {
    console.error("[agentes] no se pudo saber de quién es un chat", { codigo: "INTERNO" });
    return null;
  }
}

async function aCargo(quien: Quien, agente: Agente): Promise<boolean> {
  if (quien.esDaniel) return true;
  try {
    return (await responsableVigente(quien.workspaceId, agente)) === quien.userId;
  } catch {
    console.error("[agentes] no se pudo saber quién responde por el agente", { agente });
    return false;
  }
}

/**
 * ¿Puede quien escribe tocar lo de ese agente? Seguimiento no tiene una responsable: cada propuesta es
 * de la dueña de la consulta, y su resolver rechaza a cualquier otra persona.
 */
async function puedeTocar(quien: Quien, agente: Agente): Promise<boolean> {
  return agente === "SEGUIMIENTO" || aCargo(quien, agente);
}

async function registrado(chatId: string, messageId: string): Promise<{ agente: Agente; refId: string } | null> {
  try {
    return await mensajeRegistrado(chatId, messageId);
  } catch {
    return null;
  }
}

/** `modelo:<id>` / `hilo:<id>` → qué corrige el Vendedor. */
function refVendedor(refId: string): { tipo: "MODELO" | "HILO"; id: string } | null {
  const [tipo, id] = refId.split(":");
  if (!id) return null;
  return tipo === "modelo" ? { tipo: "MODELO", id } : tipo === "hilo" ? { tipo: "HILO", id } : null;
}

/** La confirmación, con el enlace para abrir (Saludos) o el mensaje para copiar (Cobranzas sin WhatsApp). */
const conEnlace = (r: { texto: string; abrir?: string; copiar?: string }) =>
  escaparHtml(r.texto) + (r.abrir ? `\n${escaparHtml(r.abrir)}` : "") + (r.copiar ? `\n\n${escaparHtml(r.copiar)}` : "");

async function procesarRespuesta(update: Extract<UpdateTelegram, { tipo: "RESPUESTA" }>, quien: Quien, chat: Chat, deps: DepsWebhookAgentes): Promise<void> {
  const decir = (texto: string) => mandarMensaje(chat.token, chat.chatId, escaparHtml(texto), null, deps);
  const reg = await registrado(chat.chatId, update.respondeA);
  if (!reg) {
    // Una persona puede estar respondiendo a su resumen de «Mi día»: silencio.
    if (!quien.esDaniel) return;
    // Mensajes de antes del registro, en el chat de Daniel: como siempre, por el número de mensaje.
    if (await esDelVendedor(update.respondeA, deps)) {
      await (deps.vendedor?.corregir ?? corregirVendedor)(update.respondeA, update.texto, deps.vendedor?.modelos);
      return;
    }
    await (deps.corregir ?? corregirPropuesta)(update.respondeA, update.texto, deps.periodista);
    return;
  }
  if (!(await puedeTocar(quien, reg.agente))) return void (await decir(TEXTOS_WEBHOOK_AGENTES.noEsTuyo));

  let r: ResultadoAccion;
  if (reg.agente === "PERIODISTA") {
    r = await (deps.corregirPorId ?? corregirPropuestaPorId)(reg.refId, update.texto, { ...deps.periodista, chat });
  } else if (reg.agente === "VENDEDOR") {
    const ref = refVendedor(reg.refId);
    r = ref
      ? await (deps.vendedor?.corregirPorId ?? corregirVendedorPorId)(ref.tipo, ref.id, update.texto, { ...deps.vendedor?.modelos, chat })
      : { ok: false, texto: TEXTOS_WEBHOOK_AGENTES.sinRegistro };
  } else if (reg.agente === "COBRANZAS") {
    r = await (deps.cobranzas?.resolver ?? resolverCobranza)(reg.refId, "CORREGIR", { userId: quien.userId, pedido: update.texto }, { chat });
  } else if (reg.agente === "SEGUIMIENTO") {
    r = await (deps.seguimiento?.resolver ?? resolverSeguimiento)(reg.refId, "CORREGIR", { userId: quien.userId, pedido: update.texto }, { chat });
  } else if (reg.agente === "STOCK") {
    // La respuesta de Daniel al mensaje de la compra es su corrección: vuelve a Sabi con la nota.
    // Sabi corrige en su «Mi día». Claude no interviene.
    const id = idDeRefCompra(reg.refId);
    r = !id
      ? { ok: false, texto: TEXTOS_WEBHOOK_AGENTES.sinRegistro }
      : !quien.esDaniel
        ? { ok: false, texto: TEXTOS_COMPRA.respondeSabi }
        : await (deps.stock?.compra ?? resolverCompra)(id, "CORREGIR", { userId: null, nota: update.texto, workspaceId: espacioDeLosAgentes() }, { telegram: deps });
    // No hay versión nueva que llegue a este chat: se confirma siempre.
    return void (await decir(r.texto));
  } else if (reg.agente === "SALUDOS") {
    r = await (deps.saludos?.resolver ?? resolverSaludo)(reg.refId, "CORREGIR", { userId: quien.userId, pedido: update.texto }, { chat });
  } else {
    r = { ok: false, texto: TEXTOS_WEBHOOK_AGENTES.sinRegistro };
  }
  // Si salió bien, la versión nueva ya llegó a este chat.
  if (!r.ok) await decir(r.texto);
}

/** El espacio de quien escribe: el de la persona o, para Daniel, el de los agentes. */
const espacioDe = (quien: Quien) => (quien.esDaniel ? espacioDeLosAgentes() : quien.workspaceId);

/**
 * `/falta sobres`: lo anota enseguida como «Queda poco» y ofrece cambiar el motivo (y elegir el
 * producto). Como el botón «Falta algo» de «Mi día», sólo con una responsable de Stock vigente. Un
 * texto más largo que el de «Falta algo» se recorta, no se rechaza.
 */
async function procesarComando(update: Extract<UpdateTelegram, { tipo: "COMANDO" }>, quien: Quien, chat: Chat, deps: DepsWebhookAgentes): Promise<void> {
  if (update.comando !== COMANDO_FALTA) return;
  const ws = espacioDe(quien);
  // Las personas ya pasaron por `agentesVigentesEn`; el chat de Daniel, también tiene que valer.
  if (quien.esDaniel && !(await agentesVigentesEn(ws))) return;
  const decir = (texto: string, botones: Parameters<typeof mandarMensaje>[3] = null) => mandarMensaje(chat.token, chat.chatId, escaparHtml(texto), botones, deps);
  try {
    // Lo anotado sólo sirve si alguien se va a ocupar.
    if ((await responsableVigente(ws, "STOCK")) === null) return void (await decir(TEXTOS_FALTA.sinResponsable));
  } catch {
    console.error("[agentes] no se pudo saber quién está a cargo de Stock", { codigo: "INTERNO" });
    return void (await decir(TEXTOS_FALTA.fallo));
  }
  const texto = update.argumento.slice(0, MAX_TEXTO_FALTANTE).trim();
  if (!texto) return void (await decir(TEXTOS_FALTA.sinTexto));
  try {
    const parecidos = await candidatos(ws, texto);
    const r = await anotarFaltante(ws, {
      productId: parecidos.length === 1 ? parecidos[0]!.id : undefined,
      texto,
      motivo: "POCO",
      userId: quien.userId,
      origen: "TELEGRAM",
    });
    if (!r.ok) return void (await decir(r.error));
    const respuesta = responderFalta(texto, parecidos, r.id);
    await decir(respuesta.texto, { inline_keyboard: respuesta.botones });
  } catch {
    console.error("[agentes] no se pudo anotar lo que falta", { codigo: "INTERNO" });
    await decir(TEXTOS_FALTA.fallo);
  }
}

/**
 * Un botón de lo anotado con `/falta`: lo cambia y lo confirma en el mismo mensaje. Hay dos
 * elecciones, el motivo y el producto (si quedó sin unir y hay parecidos): después de una se ofrece
 * la otra, y después de las dos el mensaje queda sin botones.
 */
async function botonFalta(falta: BotonFalta, messageId: string | null, quien: Quien, chat: Chat & { callbackId: string }, deps: DepsWebhookAgentes): Promise<void> {
  const contestar = (texto: string) => contestarBoton(chat.token, chat.callbackId, texto, deps);
  const ws = espacioDe(quien);
  try {
    const f = await faltanteDelEspacio(ws, falta.faltanteId);
    if (!f) return void (await contestar(TEXTOS_FALTA.noEncontre));
    if (!puedeCambiarFaltante(f.creadoPorUserId, quien)) return void (await contestar(TEXTOS_FALTA.noEsTuya));
    const r =
      falta.accion === "MOTIVO"
        ? await cambiarMotivoFaltante(ws, f.id, falta.motivo)
        : falta.accion === "PRODUCTO"
          ? await elegirProductoFaltante(ws, f.id, falta.productId)
          : f;
    if (!r) return void (await contestar(TEXTOS_FALTA.noEncontre));
    const confirmacion = confirmacionFalta(r.nombre, r.motivo);
    await contestar(confirmacion);
    if (!messageId) return;
    let pregunta = "";
    let botones: ReturnType<typeof botonesDeMotivo> = [];
    if (!falta.ultimo && falta.accion !== "MOTIVO") {
      // Elegido el producto, todavía se puede cambiar el motivo.
      pregunta = TEXTOS_FALTA.cambiar;
      botones = botonesDeMotivo(r.id, true);
    } else if (!falta.ultimo && !r.productId && r.texto) {
      // Elegido el motivo y sin producto: se siguen ofreciendo los parecidos (si hay).
      const parecidos = await candidatos(ws, r.texto);
      if (parecidos.length > 0) {
        pregunta = TEXTOS_FALTA.elegir;
        botones = botonesDeProducto(r.id, parecidos, true);
      }
    }
    await editarMensaje(
      chat.token,
      chat.chatId,
      messageId,
      escaparHtml(pregunta ? `${confirmacion}\n${pregunta}` : confirmacion),
      botones.length > 0 ? { inline_keyboard: botones } : null,
      deps,
    );
  } catch {
    console.error("[agentes] no se pudo cambiar lo que falta", { codigo: "INTERNO" });
    await contestar(TEXTOS_FALTA.fallo);
  }
}

const PREFIJO_DESHACER = "st:u:";
const ID_RENGLON = /^[A-Za-z0-9_-]{1,40}$/;

async function procesarBoton(update: Extract<UpdateTelegram, { tipo: "BOTON" }>, quien: Quien, chat: Chat, deps: DepsWebhookAgentes): Promise<void> {
  const { token, chatId } = chat;
  const contestar = (texto: string) => contestarBoton(token, update.callbackId, texto, deps);
  const sacarBotones = () => (update.messageId ? cambiarBotones(token, chatId, update.messageId, null, deps) : Promise.resolve(null));
  /** Contesta el botón y, si salió bien, saca los botones y lo confirma en el chat. */
  const terminar = async (r: { ok: boolean; texto: string; abrir?: string; copiar?: string }) => {
    await contestar(r.texto);
    if (r.ok) {
      await sacarBotones();
      await mandarMensaje(token, chatId, conEnlace(r), null, deps);
    }
  };

  const agente = agenteDelBoton(update.data);
  if (!agente) return void (await contestar(TEXTOS_WEBHOOK_AGENTES.noEntendi));
  // Stock: `st:u:<renglonId>` deshace el ajuste de un conteo. Le llega sólo a Daniel y sólo él lo toca.
  if (agente === "STOCK" && update.data.startsWith(PREFIJO_DESHACER)) {
    if (!quien.esDaniel) return void (await contestar(TEXTOS_WEBHOOK_AGENTES.noEsTuyo));
    const renglonId = update.data.slice(PREFIJO_DESHACER.length);
    if (!ID_RENGLON.test(renglonId)) return void (await contestar(TEXTOS_WEBHOOK_AGENTES.noEntendi));
    await terminar(await (deps.stock?.deshacer ?? deshacerAjuste)(espacioDeLosAgentes(), renglonId, null));
    return;
  }
  // Stock: `st:a:<id>` aprueba y `st:d:<id>` descarta la propuesta de compra. Le llega sólo a Daniel y sólo él lo toca.
  const compra = agente === "STOCK" ? leerBotonCompra(update.data) : null;
  if (compra) {
    if (!quien.esDaniel) return void (await contestar(TEXTOS_WEBHOOK_AGENTES.noEsTuyo));
    await terminar(await (deps.stock?.compra ?? resolverCompra)(compra.id, compra.accion, { userId: null, workspaceId: espacioDeLosAgentes() }, { telegram: deps }));
    return;
  }
  // Lo anotado con `/falta` no es de la responsable: lo cambia quien lo anotó (o Daniel).
  const falta = agente === "STOCK" ? leerBotonFalta(update.data) : null;
  if (!falta && !(await puedeTocar(quien, agente))) return void (await contestar(TEXTOS_WEBHOOK_AGENTES.noEsTuyo));

  // Stock: `st:fm:<id>:<P|A|C>` cambia el motivo, `st:fp:<id>:<productId>` elige el producto,
  // `st:fn:<id>` lo deja con el texto escrito.
  if (agente === "STOCK") {
    if (!falta) return void (await contestar(TEXTOS_WEBHOOK_AGENTES.noEntendi));
    await botonFalta(falta, update.messageId, quien, { ...chat, callbackId: update.callbackId }, deps);
    return;
  }

  // Saludos: `sa:a:<id>` Aprobar, `sa:d:<id>` Descartar (para corregir se responde al mensaje).
  if (agente === "SALUDOS") {
    const [, accion, id] = update.data.split(":");
    const cual = accion === "a" ? "APROBAR" : accion === "d" ? "DESCARTAR" : null;
    if (!cual || !id) return void (await contestar(TEXTOS_WEBHOOK_AGENTES.noEntendi));
    await terminar(await (deps.saludos?.resolver ?? resolverSaludo)(id, cual, { userId: quien.userId }, { chat }));
    return;
  }

  // Cobranzas: `co:a:<id>` Aprobar (o «Ya llamé» en el paso 3), `co:d:<id>` Descartar (para corregir se responde al mensaje).
  if (agente === "COBRANZAS") {
    const [, accion, id] = update.data.split(":");
    const cual = accion === "a" ? "APROBAR" : accion === "d" ? "DESCARTAR" : null;
    if (!cual || !id) return void (await contestar(TEXTOS_WEBHOOK_AGENTES.noEntendi));
    await terminar(await (deps.cobranzas?.resolver ?? resolverCobranza)(id, cual, { userId: quien.userId }, { chat }));
    return;
  }

  // Seguimiento: `sc:a:<id>` Aprobar, `sc:p:<id>` Seguir 7 días más, `sc:d:<id>` Descartar (para corregir se responde al mensaje;
  // «perdida» sólo se marca desde «Mi día», que pide el motivo).
  if (agente === "SEGUIMIENTO") {
    const [, accion, id] = update.data.split(":");
    const cual = accion === "a" ? "APROBAR" : accion === "d" ? "DESCARTAR" : accion === "p" ? "POSPONER" : null;
    if (!cual || !id) return void (await contestar(TEXTOS_WEBHOOK_AGENTES.noEntendi));
    await terminar(await (deps.seguimiento?.resolver ?? resolverSeguimiento)(id, cual, { userId: quien.userId }, { chat }));
    return;
  }

  // Vendedor: «Corregir» sólo explica cómo se corrige (respondiendo al mensaje); el resto, a su flujo.
  const botonVendedor = leerBotonVendedor(update.data);
  if (botonVendedor) {
    if (botonVendedor.accion === "CORREGIR") return void (await contestar("Respondé a este mensaje con lo que querés cambiar."));
    // Quién aprueba un modelo: Daniel desde su chat; la responsable, con su nombre, desde el suyo.
    const b =
      botonVendedor.accion === "APROBAR"
        ? { ...botonVendedor, aprobadoPor: quien.esDaniel ? "DANIEL" : await nombreDe(quien.workspaceId, quien.userId) }
        : botonVendedor;
    await terminar(await (deps.vendedor?.boton ?? procesarBotonVendedor)(b, deps.vendedor?.modelos));
    return;
  }

  const boton = leerBoton(update.data);
  if (!boton) return void (await contestar(TEXTOS_WEBHOOK_AGENTES.noEntendi));

  if (boton.accion === "PUBLICAR" || boton.accion === "DESCARTAR") {
    await terminar(await (boton.accion === "PUBLICAR" ? (deps.publicar ?? publicarPropuesta) : (deps.descartar ?? descartarPropuesta))(boton.propuestaId));
    return;
  }

  // Otra noticia: descarta esta (como "otra", para aprender) y corre de nuevo. La corrida nueva
  // excluye su fuente y, con énfasis, su tema (es un descarte de hoy). La nota nueva va a quien hoy
  // responde por el Periodista.
  const d = await (deps.descartar ?? descartarPropuesta)(boton.propuestaId, { otra: true });
  if (!d.ok) return void (await contestar(d.texto));
  await contestar("Buscando otra noticia…");
  await sacarBotones();
  await mandarMensaje(token, chatId, "🔁 Descarté esa. Buscando otra noticia (tarda un par de minutos)…", null, deps);
  const r = await (deps.correr ?? correrPeriodista)({ motivo: "OTRA", forzar: true }, deps.periodista);
  // Si falló, `correrPeriodista` ya avisó; los demás casos (tope, ocupado) se cuentan acá.
  if (r.estado !== "CREADA" && r.estado !== "FALLO") await mandarMensaje(token, chatId, escaparHtml(r.mensaje), null, deps);
}

export async function procesarUpdateAgentes(canal: CanalAgentes, update: UpdateTelegram, deps: DepsWebhookAgentes = {}): Promise<void> {
  try {
    if (update.tipo === "OTRO" || update.tipo === "RESPUESTA_NO_TEXTO") return;
    const token = deps.token === undefined ? tokenAgentes() : deps.token;
    if (!token) return;

    if (update.tipo === "START") {
      if (await intentarPersona(update, token, deps)) return;
      await (deps.vincular ?? vincularChatAgentes)(canal, update, token, deps);
      return;
    }

    const quien = await quienEscribe(canal, update.chatId, update.deId);
    if (!quien || !update.chatId) return;
    const chat = { token, chatId: update.chatId };
    if (update.tipo === "RESPUESTA") await procesarRespuesta(update, quien, chat, deps);
    else if (update.tipo === "COMANDO") await procesarComando(update, quien, chat, deps);
    else await procesarBoton(update, quien, chat, deps);
  } catch {
    console.error("[agentes] no se pudo procesar un aviso de Telegram", { codigo: "INTERNO" });
  }
}
