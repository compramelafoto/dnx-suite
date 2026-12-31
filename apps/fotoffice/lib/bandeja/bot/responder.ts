import "server-only";
import { BotTurnError, costMicroUsd, runBotTurn, type BotTurnInput, type BotTurnResult, type BotUsage } from "@repo/dnx-bot";
import { prisma } from "@repo/db";
import { clienteAnthropic } from "@/lib/dnx-bot/anthropic";
import { cifrasNoRespaldadas } from "@/lib/dnx-bot/cifras";
import { leerConfigBot, plataformaDe, type BotConfigFotoffice } from "@/lib/dnx-bot/config";
import { reportarIncidente } from "@/lib/dnx-bot/incidentes";
import { decidirLimites } from "@/lib/dnx-bot/limites";
import { incidenteDeTope } from "./aviso-tope";
import type { enviarTexto } from "../envio";
import { atiendeElBot, puedeResponderLibre } from "../reglas";
import { cifrasRespaldadasEnAtencion } from "./cifras-atencion";
import { asignarAVentas, enviarComoBot, marcarDisponible, pasarAPersona } from "./envio-bot";
import { guiaDeAtencion, situacionDeAtencion } from "./guia";
import { herramientasDeAtencion, type DepsAtencion } from "./herramientas";
import { archivoDeMensaje, PENDIENTE_MAXIMO_MS } from "../archivo-de-mensaje";
import { historialParaElBot, mensajeAnteriorALaPausa, MENSAJES_QUE_LEE } from "./historial";
import type { NoCliente } from "./aviso-no-cliente";
import { botEncendido } from "./interruptor";
import { registrarUsoWa, usoWa } from "./uso";
import { archivosParaComprobante } from "../comprobante/auto-decision";
import type { atenderComprobanteDelBot, SalidaAutoComprobante } from "../comprobante/auto-servidor";
import { esPropuestaDelPunto, MARCA_PROPUESTA_PUNTO, MENSAJES_PARA_EL_TURNO } from "../constantes";
import { bloqueParaElBot, type MetaFormulario } from "@/lib/meta-formularios/formulario";
import { fotografoDelChat, leerConfigSoporte, type ConfigSoporteClf } from "../soporte-clf/config";
import type { DepsSoporte } from "../soporte-clf/responder";

/**
 * Un turno del bot en un chat de la Bandeja (etapa 3a). Lo dispara `after()` cuando entra un
 * mensaje a un chat que atiende el bot. Espera unos segundos por si el cliente sigue escribiendo:
 * si entró otro mensaje, no hace nada (lo contesta la ejecución de ese mensaje). Cualquier falla
 * termina igual: el cliente recibe `TEXTO_SI_FALLA` y el chat pasa a una persona. Nunca lanza.
 */

export const TEXTO_SI_FALLA = "Gracias por escribir. Dejame chequearlo y te confirmo en un ratito.";
/** A quien no es cliente (publicidad, proveedores, spam): se lo pasamos al encargado y se le avisa al dueño. */
export const TEXTO_NO_CLIENTE = "¡Gracias por escribirnos! Se lo paso al encargado del estudio. 🙌";
export const ESPERA_MS = 4_000;
export const MAX_RESPUESTAS_POR_DIA = 60;
const MAX_VUELTAS = 6;
const TIEMPO_MAXIMO_MS = 60_000;
/** Cuánto espera el bot a que se bajen las fotos del cliente (para ver su resolución). */
const ESPERA_ARCHIVOS_VUELTAS = 20;
const ESPERA_ARCHIVOS_PASO_MS = 1_000;

export type DepsResponder = {
  ahora?: () => Date;
  esperar?: (ms: number) => Promise<void>;
  config?: () => BotConfigFotoffice;
  turno?: (i: BotTurnInput) => Promise<BotTurnResult>;
  /** El formulario de Meta que completó ese número (por omisión, el de la base). */
  formularioDelChat?: (workspaceId: string, waId: string | null, ahora: Date) => Promise<MetaFormulario | null>;
  enviar?: typeof enviarTexto;
  herramientas?: Partial<DepsAtencion>;
  avisarNoCliente?: (workspaceId: string, p: NoCliente) => Promise<void>;
  /** La verificación automática del comprobante (cobro por transferencia). */
  comprobante?: (...a: Parameters<typeof atenderComprobanteDelBot>) => Promise<SalidaAutoComprobante>;
  /**
   * Al devolver el chat al bot desde la Bandeja: si lo último es el «Dejame chequearlo…» que mandó el
   * bot cuando falló, contesta el mensaje del cliente que quedó sin respuesta (sin esperar uno nuevo).
   */
  retomar?: boolean;
  /** Tarjeta de Telegram al dueño cuando el bot le deja el chat (por omisión, la de la Bandeja). */
  avisarDerivacion?: (workspaceId: string, chatId: string, quien: { userId: number | null; nombre: string | null }) => Promise<void>;
  /** Bot de fotógrafos de CLF (número de Daniel): su configuración y sus dependencias. */
  soporte?: { config?: () => ConfigSoporteClf | null; deps?: DepsSoporte };
  /** El resumen de la charla al marcar una consulta como disponible (por omisión, `generarResumen`). */
  resumir?: (workspaceId: string, chatId: string) => Promise<string | null>;
};

export type SalidaBot = "respondio" | "derivo" | "nada";

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function ultimoMensaje(chatId: string) {
  return prisma.fotofficeWaMensaje.findFirst({
    where: { chatId, ...MENSAJES_PARA_EL_TURNO },
    orderBy: { createdAt: "desc" },
    select: { id: true, direccion: true, autor: true, texto: true },
  });
}

/** ¿Es el texto que manda el bot cuando falla, justo después de un mensaje del cliente? */
async function esFallaTrasElCliente(chatId: string, m: { id: string; direccion: string; autor: string; texto: string | null }): Promise<boolean> {
  if (m.direccion !== "SALIENTE" || m.autor !== "BOT" || m.texto !== TEXTO_SI_FALLA) return false;
  const previos = await prisma.fotofficeWaMensaje.findMany({
    where: { chatId, ...MENSAJES_PARA_EL_TURNO },
    orderBy: { createdAt: "desc" },
    take: 2,
    select: { id: true, direccion: true },
  });
  return previos[0]?.id === m.id && previos[1]?.direccion === "ENTRANTE";
}

/** ¿Hay archivos del cliente de los últimos minutos que todavía se están bajando (otra ejecución)? */
async function hayArchivosBajando(chatId: string, ahora: Date): Promise<boolean> {
  const recientes = (await prisma.fotofficeWaMensaje.findMany({
    where: { chatId, direccion: "ENTRANTE", createdAt: { gte: new Date(ahora.getTime() - PENDIENTE_MAXIMO_MS) } },
    select: { direccion: true, tipo: true, media: true, createdAt: true },
  })) as { direccion: string; tipo: string; media: unknown; createdAt: Date }[];
  return recientes.some((m) => archivoDeMensaje(m.tipo, m.media, { direccion: m.direccion, createdAt: m.createdAt, ahora })?.estado === "PENDIENTE");
}

/**
 * El id contra el que se compara antes de enviar: el último mensaje (no SISTEMA) si es un saliente
 * del bot posterior al del cliente que se está contestando; si no, el del cliente (y si entró otro
 * mensaje del cliente, no coincide y la respuesta no sale, como siempre).
 */
async function ultimoSalienteDelTurno(chatId: string, ultimoEntranteId: string): Promise<string> {
  const ultimo = await prisma.fotofficeWaMensaje.findFirst({
    where: { chatId, ...MENSAJES_PARA_EL_TURNO },
    orderBy: { createdAt: "desc" },
    select: { id: true, direccion: true, autor: true },
  });
  if (!ultimo || ultimo.id === ultimoEntranteId) return ultimoEntranteId;
  return ultimo.direccion === "SALIENTE" && ultimo.autor === "BOT" && !(await entroOtroDelCliente(chatId, ultimoEntranteId)) ? ultimo.id : ultimoEntranteId;
}

async function entroOtroDelCliente(chatId: string, ultimoEntranteId: string): Promise<boolean> {
  // Lo que dispara un turno: un mensaje del cliente o la propuesta del grupo de un punto.
  const ultimoDelCliente = await prisma.fotofficeWaMensaje.findFirst({
    where: { chatId, OR: [{ direccion: "ENTRANTE" }, { direccion: "SISTEMA", texto: { startsWith: MARCA_PROPUESTA_PUNTO } }] },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  return ultimoDelCliente !== null && ultimoDelCliente.id !== ultimoEntranteId;
}

/** El texto final del modelo: el último mensaje del asistente (sin lo que dijo entre herramientas). */
function textoFinal(appended: BotTurnResult["appended"]): string {
  const ultimo = [...appended].reverse().find((m) => m.role === "assistant");
  if (!ultimo) return "";
  if (typeof ultimo.content === "string") return ultimo.content.trim();
  if (!Array.isArray(ultimo.content)) return "";
  return (ultimo.content as { type?: string; text?: string }[])
    .filter((b) => b?.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join("")
    .trim();
}

export async function responderConBot(chatId: string, deps: DepsResponder = {}): Promise<SalidaBot> {
  try {
    return await turno(chatId, deps);
  } catch (e) {
    console.error("[fotoffice][whatsapp] el bot falló sin poder avisar", e instanceof Error ? e.name : "desconocido");
    return "nada";
  }
}

async function turno(chatId: string, deps: DepsResponder): Promise<SalidaBot> {
  const ahora = deps.ahora ?? (() => new Date());
  const cfg = (deps.config ?? leerConfigBot)();
  if (!cfg.enabled || !cfg.anthropicApiKey) return "nada";

  const chat = await prisma.fotofficeWaChat.findUnique({
    where: { id: chatId },
    select: { id: true, workspaceId: true, waId: true, clientId: true, estado: true, asignadoUserId: true, botPausadoHasta: true, botExcluido: true, ultimoEntranteEn: true, nombre: true, canal: true, usuarioInstagram: true },
  });
  if (!chat) return "nada";
  const canal = chat.canal === "INSTAGRAM" ? "INSTAGRAM" : "WHATSAPP";
  const workspaceId = chat.workspaceId;
  const estado = { ...chat, estado: chat.estado as "BOT" | "HUMANO" | "RESUELTO" };
  if (!atiendeElBot(estado, ahora()) || !puedeResponderLibre(estado, ahora())) return "nada";
  if (!(await botEncendido(workspaceId))) return "nada";

  // Número de Daniel (bot de fotógrafos de CLF): sólo se contesta a los fotógrafos que él marcó.
  const soporte = (deps.soporte?.config ?? leerConfigSoporte)();
  const enSoporte = soporte !== null && soporte.workspaceId === workspaceId;
  const fotografo = enSoporte ? fotografoDelChat(soporte, chat.waId) : null;
  if (enSoporte && (fotografo === null || canal !== "WHATSAPP")) return "nada";

  const antes = await ultimoMensaje(chatId);
  // Lo último tiene que ser del cliente, o la propuesta del grupo de un punto de recepción. Al retomar,
  // también vale el «Dejame chequearlo…» de una falla: se contesta lo que el cliente había escrito.
  const retomaFalla = deps.retomar === true && !!antes && (await esFallaTrasElCliente(chatId, antes));
  if (!antes || (antes.direccion !== "ENTRANTE" && !esPropuestaDelPunto(antes) && !retomaFalla)) return "nada";
  await (deps.esperar ?? dormir)(ESPERA_MS);
  const despues = await ultimoMensaje(chatId);
  if (despues?.id !== antes.id) return "nada";
  // La foto la baja la ejecución del mensaje que la trajo; si el cliente escribió después, ésta la espera.
  for (let i = 0; i < ESPERA_ARCHIVOS_VUELTAS && (await hayArchivosBajando(chatId, ahora())); i++) {
    await (deps.esperar ?? dormir)(ESPERA_ARCHIVOS_PASO_MS);
  }
  if ((await ultimoMensaje(chatId))?.id !== antes.id) return "nada";

  if (enSoporte && fotografo !== null) {
    if (retomaFalla) return "nada";
    const { responderSoporteClf } = await import("../soporte-clf/responder");
    return responderSoporteClf({
      chat: { id: chat.id, workspaceId, nombre: chat.nombre },
      userId: fotografo,
      ultimoMensajeId: antes.id,
      ahora,
      cfg: soporte!,
      deps: { enviar: deps.enviar, avisarDerivacion: deps.avisarDerivacion, ...deps.soporte?.deps },
    });
  }

  const leidos = (await prisma.fotofficeWaMensaje.findMany({
    where: { chatId, workspaceId },
    orderBy: { createdAt: "desc" },
    take: MENSAJES_QUE_LEE,
    select: { id: true, direccion: true, autor: true, tipo: true, texto: true, media: true, createdAt: true },
  })).filter((m) => !(retomaFalla && m.id === antes.id));
  // La última tanda del cliente (antes de dar vuelta la lista: `reverse` la cambia).
  const posiblesComprobantes = archivosParaComprobante(leidos);
  const h = historialParaElBot(leidos.reverse(), undefined, ahora());
  if (!h) return "nada";
  const mensajeAnterior = mensajeAnteriorALaPausa(leidos);

  const plataforma = plataformaDe(workspaceId);
  const ultimoMensajeId = antes.id;
  const incidente = (codigo: string, detalle: string, urgente = false) =>
    reportarIncidente({ plataforma, area: "whatsapp", codigo, ids: { chatId }, detalle, urgente }).catch(() => undefined);
  const fallar = async (codigo: string, detalle: string, urgente = false): Promise<SalidaBot> => {
    await incidente(codigo, detalle, urgente);
    const salida = await enviarComoBot(workspaceId, chatId, TEXTO_SI_FALLA, { ultimoMensajeId }, { ahora: ahora(), enviar: deps.enviar });
    if (salida === "omitido") return "nada";
    await pasarAPersona(workspaceId, chatId, "el bot no pudo responder", ahora());
    return "derivo";
  };
  const cobrar = (usage: BotUsage, contarMensaje: boolean) =>
    registrarUsoWa({ plataforma, chatId, usage, costMicroUsd: costMicroUsd(cfg.model, usage), contarMensaje, ahora: ahora() }).catch((e) =>
      console.error("[fotoffice][whatsapp] no se pudo registrar el uso del bot", e instanceof Error ? e.name : "desconocido"),
    );

  const limites = decidirLimites({ ...cfg.limits, maxMessagesPerUserPerDay: MAX_RESPUESTAS_POR_DIA }, await usoWa({ plataforma, chatId, ahora: ahora() }));
  if (!limites.permitido) {
    const i = incidenteDeTope(limites.motivo, ahora());
    return fallar(i.codigo, i.detalle, i.urgente);
  }

  // El bot cobra por transferencia: si mandó un comprobante de un pedido que espera el pago, se verifica
  // antes de hablar con el modelo. Si se acreditó o pasa a una persona, el bot no contesta otra cosa.
  if (posiblesComprobantes.length > 0) {
    const atender = deps.comprobante ?? (await import("../comprobante/auto-servidor")).atenderComprobanteDelBot;
    const r = await atender({ id: chat.id, workspaceId, waId: chat.waId, nombre: chat.nombre }, posiblesComprobantes, ahora(), {
      responder: (texto) => enviarComoBot(workspaceId, chatId, texto, { ultimoMensajeId }, { ahora: ahora(), enviar: deps.enviar }),
      pasar: (motivo) => pasarAPersona(workspaceId, chatId, motivo, ahora()),
    });
    if (r === "ACREDITADO") return "respondio";
    if (r === "A_PERSONA") return "derivo";
    if (r === "OMITIDO") return "nada";
  }

  const estudio = await prisma.fotofficeWorkspaceBranding
    .findUnique({ where: { workspaceId }, select: { commercialName: true } })
    .then((b) => b?.commercialName ?? "el estudio")
    .catch(() => "el estudio");
  const { tools, pedidoDePersona, destinoDePersona, pedidoDeSilencio, paseAVentas, marcaDelTurno } = herramientasDeAtencion(workspaceId, deps.herramientas, {
    id: chat.id, waId: chat.waId, clientId: chat.clientId, nombre: chat.nombre,
    ...(canal === "INSTAGRAM" ? { canal, usuarioInstagram: chat.usuarioInstagram ?? null } : {}),
  }, h.fotos, h.fotosBajando);
  // En Instagram el `waId` es el IGSID: la cotización en preparación se busca por el chat.
  const enPreparacion = await import("@/lib/presupuesto-automatico/flujo")
    .then((m) => (canal === "INSTAGRAM" ? m.enPreparacionParaInstagram(workspaceId, chat.id, ahora()) : m.enPreparacionParaWhatsapp(workspaceId, chat.waId)))
    .catch(() => false);
  // Si completó el formulario de un anuncio de Meta, el bot ya sabe lo que contestó.
  let formularioDeMeta: string | null = null;
  if (canal !== "INSTAGRAM") {
    try {
      const buscar = deps.formularioDelChat ?? (await import("@/lib/meta-formularios/servidor")).formularioDelChat;
      const m = await buscar(workspaceId, chat.waId, ahora());
      formularioDeMeta = m ? bloqueParaElBot(m, enPreparacion) : null;
    } catch {
      formularioDeMeta = null;
    }
  }

  let result: BotTurnResult;
  try {
    result = await (deps.turno ?? runBotTurn)({
      client: clienteAnthropic(),
      model: cfg.model,
      effort: cfg.effort,
      systemGuide: guiaDeAtencion(),
      situation: situacionDeAtencion({ estudio, cliente: chat.nombre, ahora: ahora(), presupuestoEnPreparacion: enPreparacion, formularioDeMeta, mensajeAnterior, ...(canal === "INSTAGRAM" ? { canal } : {}) }),
      tools,
      actor: { userId: 0, role: "CLIENTE_WHATSAPP", email: "", name: chat.nombre },
      history: h.history,
      userText: h.userText,
      maxIterations: Math.min(cfg.maxIterations, MAX_VUELTAS),
      deadlineMs: Date.now() + TIEMPO_MAXIMO_MS,
      onText: () => undefined,
      proposeWrite: async () => {
        throw new Error("El bot de WhatsApp no tiene herramientas de escritura");
      },
      onProposal: () => undefined,
    });
  } catch (e) {
    if (e instanceof BotTurnError) await cobrar(e.usage, false);
    const causa = e instanceof BotTurnError ? e.cause : e;
    return fallar(`api_${causa instanceof Error ? causa.name : "error"}`, causa instanceof Error ? causa.message : String(causa));
  }
  await cobrar(result.usage, true);
  // La charla es de otra marca (CompraMeLaFoto): queda la etiqueta en la Bandeja.
  const marca = marcaDelTurno();
  if (marca) {
    await prisma.fotofficeWaChat
      .updateMany({ where: { id: chatId, workspaceId, marca: null }, data: { marca } })
      .catch((e) => console.warn("[fotoffice][whatsapp] no se pudo guardar la marca del chat", e instanceof Error ? e.name : "desconocido"));
  }

  const silencio = result.outcome === "ok" ? pedidoDeSilencio() : null;
  if (silencio) {
    const salida = await enviarComoBot(workspaceId, chatId, TEXTO_NO_CLIENTE, { ultimoMensajeId }, { ahora: ahora(), enviar: deps.enviar });
    if (salida === "omitido") return "nada";
    const avisar = deps.avisarNoCliente ?? (await import("./aviso-no-cliente-servidor")).avisarNoClienteAlDueno;
    await avisar(workspaceId, {
      nombre: chat.nombre, waId: chat.waId, motivo: silencio, texto: h.userText,
      ...(canal === "INSTAGRAM" ? { canal, usuarioInstagram: chat.usuarioInstagram ?? null } : {}),
    });
    await pasarAPersona(workspaceId, chatId, `no es un cliente (${silencio}); se avisó al dueño por Telegram`, ahora());
    return "derivo";
  }

  const texto = textoFinal(result.appended);
  if (result.outcome !== "ok" || !texto) return fallar(`turno_${result.outcome}`, result.outcome);

  // Los importes de ese mensaje anterior también valen: ya se los dijimos nosotros.
  const dicho = mensajeAnterior ? [{ role: "assistant" as const, content: mensajeAnterior }, ...h.history] : h.history;
  const sueltas = cifrasNoRespaldadas(texto, cifrasRespaldadasEnAtencion(dicho, result.appended, texto));
  if (sueltas.length > 0) return fallar("cifra_no_respaldada", sueltas.join(", "));

  const pase = paseAVentas();
  // Con la cotización del paquete, el sistema ya le mandó el enlace en este turno (un mensaje del
  // bot): la respuesta sale igual si el cliente no escribió nada después.
  const condicion = pase ? { ultimoMensajeId: await ultimoSalienteDelTurno(chatId, ultimoMensajeId) } : { ultimoMensajeId };
  const salida = await enviarComoBot(workspaceId, chatId, texto, condicion, { ahora: ahora(), enviar: deps.enviar });
  if (salida === "omitido") return "nada";
  if (salida === "fallo") await incidente("envio_fallo", "Meta rechazó el mensaje del bot");
  if (pase) {
    // Sin persona: consulta de evento en modo DISPONIBLES. Se marca para el equipo y el bot la sigue atendiendo.
    if (pase.persona === null) {
      await marcarDisponible(workspaceId, chatId, pase.motivo, ahora(), { resumir: deps.resumir });
      return "respondio";
    }
    await asignarAVentas(workspaceId, chatId, { userId: pase.persona.userId, nombre: pase.persona.nombre }, pase.motivo, ahora(), pase.evento);
    return "derivo";
  }
  const motivo = pedidoDePersona();
  if (motivo) {
    await pasarAPersona(workspaceId, chatId, motivo, ahora(), destinoDePersona());
    // Si quedó a cargo del dueño que usa Telegram, le llega la tarjeta con el resumen (como al derivar a mano).
    const avisar = deps.avisarDerivacion ?? (await import("../telegram")).avisarDerivacion;
    await avisar(workspaceId, chatId, { userId: null, nombre: "Bot" }).catch(() => undefined);
    return "derivo";
  }
  return "respondio";
}
