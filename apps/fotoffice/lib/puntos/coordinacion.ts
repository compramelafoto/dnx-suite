import "server-only";
import { prisma } from "@repo/db";
import { escribirSistema } from "@/lib/bandeja/acciones";
import { MARCA_PROPUESTA_PUNTO } from "@/lib/bandeja/constantes";
import { enviarAvisoDelBot, type SalidaEnvioBot } from "@/lib/bandeja/bot/envio-bot";
import { puedeResponderLibre } from "@/lib/bandeja/reglas";
import { leerTokenTelegram } from "@/lib/integrations/telegram/credentials";
import { contestarBoton, editarMensaje, mandarMensaje, responderMensaje, type TecladoTelegram } from "@/lib/telegram/api";
import type { ConexionTelegram } from "@/lib/telegram/conexion";
import type { UpdateTelegram } from "@/lib/telegram/webhook";
import {
  botonesCoordinacion,
  leerBotonPunto,
  lineaDeRespuesta,
  tarjetaCoordinacion,
  textoConfirmadoAlCliente,
  TEXTOS_COORDINACION,
  type AccionPunto,
  type TipoCoordinacion,
} from "./coordinacion-puro";
import { dentroDelHorario, horarioSugerido } from "./horario";
import { puntoPorChatTelegram, puntoPorId, type PuntoRecepcion } from "./puntos";

/**
 * Coordinaciones de entregas y retiros en un punto de recepción (diseño 2026-12-07 §4–§5). El bot
 * pide un día y hora; acá se guarda la coordinación y se manda al grupo de Telegram del punto con
 * tres botones. Sólo un toque del grupo le contesta al cliente: el bot nunca confirma solo.
 *
 * Nada de acá lanza. En el registro sólo quedan códigos de error: nunca chats, teléfonos, nombres
 * ni textos de clientes.
 */

export type DatosCoordinacion = {
  puntoId: string;
  tipo: TipoCoordinacion;
  inicio: Date;
  nombreCliente: string;
  detalle: string;
  pedidoId?: string | null;
};

export type ResultadoCoordinacion =
  | { ok: true }
  | { ok: false; motivo: "FUERA_DE_HORARIO"; sugerido: Date }
  | { ok: false; motivo: "SIN_GRUPO" | "ERROR" };

export type EstadoCoordinacion = "PENDIENTE" | "CONFIRMADA" | "OTRO_HORARIO" | "RECHAZADA" | "CANCELADA";

export type FilaCoordinacion = {
  id: string;
  workspaceId: string;
  puntoId: string;
  waChatId: string;
  pedidoId: string | null;
  tipo: string;
  inicio: Date;
  detalle: string;
  nombreCliente: string;
  estado: string;
  /** El mensaje del grupo que la representa: la tarjeta mientras está PENDIENTE, la pregunta en OTRO_HORARIO. */
  telegramMessageId: string | null;
  contestoNombre: string | null;
};

/** Lo mínimo de la base que usa este módulo: se reemplaza en las pruebas. */
export type DbCoordinaciones = {
  /** Las del chat que todavía esperan algo del grupo (PENDIENTE u OTRO_HORARIO). */
  abiertasDelChat: (workspaceId: string, waChatId: string) => Promise<FilaCoordinacion[]>;
  crear: (workspaceId: string, waChatId: string, d: DatosCoordinacion) => Promise<FilaCoordinacion>;
  porId: (workspaceId: string, id: string) => Promise<FilaCoordinacion | null>;
  /** La que espera la propuesta del grupo citando ese mensaje (OTRO_HORARIO). */
  porMensaje: (workspaceId: string, puntoId: string, messageId: string) => Promise<FilaCoordinacion | null>;
  /** Cambia el estado sólo si sigue en `desde` (un solo toque gana). */
  pasar: (id: string, desde: string, datos: { estado: EstadoCoordinacion; contestoNombre?: string; contestoEn?: Date }) => Promise<boolean>;
  ponerMensaje: (id: string, messageId: string) => Promise<void>;
  chat: (workspaceId: string, waChatId: string) => Promise<{ ultimoEntranteEn: Date | null } | null>;
  /** Deja un mensaje SISTEMA en el chat de WhatsApp y devuelve su hora. */
  anotar: (workspaceId: string, waChatId: string, texto: string) => Promise<Date>;
  /** ¿Salió (o quedó simulada) una respuesta del bot posterior a `desde`? */
  respondioDespues: (workspaceId: string, waChatId: string, desde: Date) => Promise<boolean>;
};

const SELECCION = {
  id: true, workspaceId: true, puntoId: true, waChatId: true, pedidoId: true, tipo: true, inicio: true,
  detalle: true, nombreCliente: true, estado: true, telegramMessageId: true, contestoNombre: true,
} as const;

const dbReal: DbCoordinaciones = {
  abiertasDelChat: (workspaceId, waChatId) =>
    prisma.fotofficeCoordinacionPunto.findMany({ where: { workspaceId, waChatId, estado: { in: ["PENDIENTE", "OTRO_HORARIO"] } }, select: SELECCION }),
  crear: (workspaceId, waChatId, d) =>
    prisma.fotofficeCoordinacionPunto.create({
      data: { workspaceId, waChatId, puntoId: d.puntoId, pedidoId: d.pedidoId ?? null, tipo: d.tipo, inicio: d.inicio, detalle: d.detalle, nombreCliente: d.nombreCliente },
      select: SELECCION,
    }),
  porId: (workspaceId, id) => prisma.fotofficeCoordinacionPunto.findFirst({ where: { id, workspaceId }, select: SELECCION }),
  porMensaje: (workspaceId, puntoId, messageId) =>
    prisma.fotofficeCoordinacionPunto.findFirst({
      where: { workspaceId, puntoId, telegramMessageId: messageId, estado: "OTRO_HORARIO" },
      orderBy: { createdAt: "desc" },
      select: SELECCION,
    }),
  pasar: async (id, desde, datos) => (await prisma.fotofficeCoordinacionPunto.updateMany({ where: { id, estado: desde }, data: datos })).count === 1,
  ponerMensaje: async (id, messageId) => {
    await prisma.fotofficeCoordinacionPunto.update({ where: { id }, data: { telegramMessageId: messageId } });
  },
  chat: (workspaceId, waChatId) => prisma.fotofficeWaChat.findFirst({ where: { id: waChatId, workspaceId }, select: { ultimoEntranteEn: true } }),
  anotar: async (workspaceId, waChatId, texto) => {
    const en = new Date();
    await prisma.$transaction((tx) => escribirSistema(tx, workspaceId, waChatId, texto, en));
    return en;
  },
  respondioDespues: async (workspaceId, chatId, desde) =>
    (await prisma.fotofficeWaMensaje.count({
      where: { workspaceId, chatId, direccion: "SALIENTE", autor: "BOT", createdAt: { gt: desde }, estadoEnvio: { in: ["ENVIADO", "ENTREGADO", "LEIDO", "SIMULADO"] } },
    })) > 0,
};

/** Lo que se le pide a Telegram. Nunca lanza (la API ya no lanza). */
export type ApiPunto = {
  mandar: (token: string, chatId: string, html: string, teclado: TecladoTelegram | null, responderA?: string) => Promise<string | null>;
  editar: (token: string, chatId: string, messageId: string, html: string, teclado: TecladoTelegram | null) => Promise<void>;
  contestar: (token: string, callbackId: string, texto: string) => Promise<void>;
};

export const API_REAL: ApiPunto = {
  mandar: async (token, chatId, html, teclado, responderA) => {
    const r = responderA ? await responderMensaje(token, chatId, html, responderA, teclado) : await mandarMensaje(token, chatId, html, teclado);
    if (!r.ok) console.warn("[puntos][coordinacion] Telegram no recibió un mensaje", { codigo: r.codigo });
    return r.ok ? r.resultado.messageId : null;
  },
  editar: async (token, chatId, messageId, html, teclado) => {
    const r = await editarMensaje(token, chatId, messageId, html, teclado);
    if (!r.ok) console.warn("[puntos][coordinacion] no se pudo editar la tarjeta", { codigo: r.codigo });
  },
  contestar: async (token, callbackId, texto) => {
    await contestarBoton(token, callbackId, texto);
  },
};

export type PuntoParaCoordinar = Pick<PuntoRecepcion, "id" | "nombre" | "direccion" | "localidad" | "telegramChatId" | "activo" | "horaDesde" | "horaHasta" | "dias">;

export type DepsCoordinacion = {
  db?: DbCoordinaciones;
  api?: Partial<ApiPunto>;
  punto?: (workspaceId: string, puntoId: string) => Promise<PuntoParaCoordinar | null>;
  puntoDelChat?: (workspaceId: string, telegramChatId: string) => Promise<PuntoParaCoordinar | null>;
  token?: (workspaceId: string) => Promise<string | null>;
  ahora?: () => Date;
  /**
   * Le escribe al cliente por WhatsApp y lo deja en el chat (por omisión `enviarAvisoDelBot`). `nota`:
   * el SISTEMA que queda si el chat lo atiende una persona.
   */
  enviarAlCliente?: (workspaceId: string, waChatId: string, texto: string, nota?: string) => Promise<SalidaEnvioBot>;
  /** Un turno del bot en ese chat (por omisión `responderConBot`). */
  turnoDelBot?: (waChatId: string) => Promise<"respondio" | "derivo" | "nada">;
};

const MAX_PROPUESTA = 500;

function registrar(donde: string, e: unknown): void {
  const codigo = (e as { code?: unknown } | null)?.code;
  console.error(`[puntos][coordinacion] ${donde} falló`, { codigo: typeof codigo === "string" ? codigo : e instanceof Error ? e.name : "ERROR" });
}

function armar(deps: DepsCoordinacion) {
  return {
    db: deps.db ?? dbReal,
    api: { ...API_REAL, ...deps.api } as ApiPunto,
    punto: deps.punto ?? ((w: string, id: string) => puntoPorId(w, id)),
    puntoDelChat: deps.puntoDelChat ?? ((w: string, c: string) => puntoPorChatTelegram(w, c)),
    token: deps.token ?? leerTokenTelegram,
    ahora: deps.ahora ?? (() => new Date()),
    enviarAlCliente: deps.enviarAlCliente ?? ((w: string, c: string, t: string, nota?: string) => enviarAvisoDelBot(w, c, t, { notaSiLoAtiendeUnaPersona: nota })),
    turnoDelBot:
      deps.turnoDelBot ??
      (async (c: string) => {
        // Import dinámico: el bot trae su paquete y sus dependencias sólo cuando hace falta.
        const { responderConBot } = await import("@/lib/bandeja/bot/responder");
        return responderConBot(c);
      }),
  };
}

export const tarjetaDe = (c: FilaCoordinacion, punto: { nombre: string }) =>
  tarjetaCoordinacion({ tipo: c.tipo as TipoCoordinacion, inicio: c.inicio, nombreCliente: c.nombreCliente, detalle: c.detalle }, punto);

/**
 * Pide al grupo del punto que acepte el día y la hora. Antes cancela las que el mismo chat tenía
 * abiertas (la tarjeta vieja queda «Reemplazada», RF 4). Fuera del horario del punto o en el
 * pasado no manda nada y sugiere el primer turno válido (RF 1).
 */
export async function pedirCoordinacion(workspaceId: string, waChatId: string, d: DatosCoordinacion, deps: DepsCoordinacion = {}): Promise<ResultadoCoordinacion> {
  const x = armar(deps);
  try {
    const punto = await x.punto(workspaceId, d.puntoId);
    if (!punto) return { ok: false, motivo: "ERROR" };
    if (!punto.activo || !punto.telegramChatId) return { ok: false, motivo: "SIN_GRUPO" };
    const token = await x.token(workspaceId);
    if (!token) return { ok: false, motivo: "SIN_GRUPO" };

    const ahora = x.ahora();
    if (!dentroDelHorario(punto, d.inicio) || d.inicio.getTime() <= ahora.getTime()) {
      return { ok: false, motivo: "FUERA_DE_HORARIO", sugerido: horarioSugerido(punto, d.inicio, ahora) };
    }

    for (const vieja of await x.db.abiertasDelChat(workspaceId, waChatId)) {
      const cancelada = await x.db.pasar(vieja.id, vieja.estado, { estado: "CANCELADA" });
      // La pregunta de «Otro horario» se deja como está: sólo la tarjeta tiene botones para sacar.
      if (!cancelada || vieja.estado !== "PENDIENTE" || !vieja.telegramMessageId) continue;
      const suPunto = vieja.puntoId === punto.id ? punto : await x.punto(workspaceId, vieja.puntoId);
      if (!suPunto?.telegramChatId) continue;
      await x.api.editar(token, suPunto.telegramChatId, vieja.telegramMessageId, `${tarjetaDe(vieja, suPunto)}\n\n${TEXTOS_COORDINACION.reemplazada}`, null);
    }

    const c = await x.db.crear(workspaceId, waChatId, d);
    const messageId = await x.api.mandar(token, punto.telegramChatId, tarjetaDe(c, punto), botonesCoordinacion(c.id));
    if (!messageId) {
      await x.db.pasar(c.id, "PENDIENTE", { estado: "CANCELADA" });
      return { ok: false, motivo: "ERROR" };
    }
    await x.db.ponerMensaje(c.id, messageId);
    return { ok: true };
  } catch (e) {
    registrar("pedirCoordinacion", e);
    return { ok: false, motivo: "ERROR" };
  }
}

const ESTADO_DE: Record<AccionPunto, EstadoCoordinacion> = { si: "CONFIRMADA", otro: "OTRO_HORARIO", no: "RECHAZADA" };

/**
 * Un toque en «Sí, puede», «Otro horario» o «Ese día no» (`pr:…`). Sólo cuenta si viene del grupo
 * del punto de esa coordinación (RF 5) y si la coordinación sigue PENDIENTE (RF 2: gana el primero).
 */
export async function atenderBotonPunto(conexion: ConexionTelegram, update: UpdateTelegram, deps: DepsCoordinacion = {}): Promise<void> {
  if (update.tipo !== "BOTON") return;
  const boton = leerBotonPunto(update.data);
  if (!boton) return;
  const x = armar(deps);
  const { workspaceId } = conexion;
  try {
    const token = await x.token(workspaceId);
    if (!token) return;
    const contestar = (texto: string) => x.api.contestar(token, update.callbackId, texto);

    const c = await x.db.porId(workspaceId, boton.id);
    const punto = c ? await x.punto(workspaceId, c.puntoId) : null;
    if (!c || !punto) {
      await contestar("Esa coordinación ya no existe.");
      return;
    }
    if (!punto.telegramChatId || update.chatId !== punto.telegramChatId) {
      await contestar("Esto se contesta desde el grupo del punto.");
      return;
    }

    const nombre = update.nombre?.trim() || "alguien del grupo";
    const ahora = x.ahora();
    if (!(await x.db.pasar(c.id, "PENDIENTE", { estado: ESTADO_DE[boton.accion], contestoNombre: nombre, contestoEn: ahora }))) {
      const actual = await x.db.porId(workspaceId, c.id);
      await contestar(actual?.estado === "CANCELADA" ? "El cliente la cambió por otra." : `Ya lo contestó ${actual?.contestoNombre ?? "otra persona"}`);
      return;
    }
    await contestar("Listo");

    const grupo = punto.telegramChatId;
    const tarjeta = c.telegramMessageId ?? update.messageId;
    if (tarjeta) await x.api.editar(token, grupo, tarjeta, `${tarjetaDe(c, punto)}\n\n${lineaDeRespuesta(boton.accion, nombre)}`, null);
    const alGrupo = (texto: string) => x.api.mandar(token, grupo, texto, null, tarjeta ?? undefined);

    if (boton.accion === "otro") {
      const pregunta = await alGrupo(`${TEXTOS_COORDINACION.pregunta}\n${TEXTOS_COORDINACION.comoContestar}`);
      if (pregunta) await x.db.ponerMensaje(c.id, pregunta);
      return;
    }

    const texto = boton.accion === "si" ? textoConfirmadoAlCliente(c.tipo as TipoCoordinacion, c.inicio, punto) : TEXTOS_COORDINACION.rechazada;
    const chat = await x.db.chat(workspaceId, c.waChatId);
    if (!chat || !puedeResponderLibre(chat, ahora)) {
      await alGrupo(TEXTOS_COORDINACION.fueraDeVentana);
      return;
    }
    const nota = `${boton.accion === "si" ? "Confirmado" : "Rechazado"} por ${nombre} desde el grupo de ${punto.nombre}`;
    const salida = await x.enviarAlCliente(workspaceId, c.waChatId, texto, nota);
    if (salida === "fallo" || salida === "omitido") await alGrupo(TEXTOS_COORDINACION.noSalio);
  } catch (e) {
    registrar("atenderBotonPunto", e);
  }
}

/**
 * Una respuesta en el grupo citando «¿Qué horario le proponemos?». Queda en el chat de WhatsApp
 * como «[el punto propone: …]» y le toca al bot ofrecérsela al cliente. Devuelve `false` si no es
 * una respuesta a una pregunta de un punto (entonces sigue la Bandeja).
 */
export async function atenderRespuestaPunto(conexion: ConexionTelegram, update: UpdateTelegram, deps: DepsCoordinacion = {}): Promise<boolean> {
  if (update.tipo !== "RESPUESTA") return false;
  const x = armar(deps);
  const { workspaceId } = conexion;
  let esDelPunto = false;
  try {
    const punto = await x.puntoDelChat(workspaceId, update.chatId);
    if (!punto?.telegramChatId || punto.telegramChatId !== update.chatId) return false;
    const c = await x.db.porMensaje(workspaceId, punto.id, update.respondeA);
    if (!c) return false;
    esDelPunto = true;

    const anotadaEn = await x.db.anotar(workspaceId, c.waChatId, `${MARCA_PROPUESTA_PUNTO} ${update.texto.trim().slice(0, MAX_PROPUESTA)}]`);
    const token = await x.token(workspaceId);
    const alGrupo = (texto: string) => (token ? x.api.mandar(token, punto.telegramChatId!, texto, null, update.messageId ?? undefined) : Promise.resolve(null));

    const chat = await x.db.chat(workspaceId, c.waChatId);
    if (!chat || !puedeResponderLibre(chat, x.ahora())) {
      await alGrupo(TEXTOS_COORDINACION.fueraDeVentana);
      return true;
    }
    // Sólo se avisa «se lo pasé» si de verdad salió una respuesta del bot después de la propuesta.
    const salida = await x.turnoDelBot(c.waChatId);
    const paso = salida === "respondio" && (await x.db.respondioDespues(workspaceId, c.waChatId, anotadaEn));
    await alGrupo(paso ? TEXTOS_COORDINACION.propuestaRecibida : TEXTOS_COORDINACION.botNoPudo);
    return true;
  } catch (e) {
    registrar("atenderRespuestaPunto", e);
    return esDelPunto;
  }
}
