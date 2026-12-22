/**
 * Reglas de la Bandeja de WhatsApp: quién atiende un chat y cómo cambia con cada hecho
 * (§3 del diseño `2026-10-09-bandeja-whatsapp-design.md`). Módulo PURO: sin base ni servidor,
 * lo usan el registro, las acciones, la pantalla y las pruebas. Cada función recibe el estado del
 * chat y devuelve el PARCHE a escribir y, si corresponde, el mensaje SISTEMA a dejar en la
 * conversación (así las acciones quedan con autor y hora).
 */

import type { EstadoDelChat } from "./constantes";

/** Lo mínimo del chat que las reglas necesitan. */
export type EstadoChat = {
  estado: EstadoDelChat;
  asignadoUserId: number | null;
  botPausadoHasta: Date | null;
  ultimoEntranteEn: Date | null;
  /** El bot nunca atiende este número (lo marca una persona desde la Bandeja). */
  botExcluido?: boolean;
  /** Quién lo resolvió (para filtrar «Resueltos de Camila»). Se borra al reabrirse. */
  resueltoPorUserId?: number | null;
  /** A quién se le derivó y todavía no lo abrió. */
  derivadoSinVerUserId?: number | null;
  /** Por qué el bot lo pasó a una persona ("EVENTO": consulta de cobertura de un evento). */
  motivoPase?: string | null;
  /** Quién tomó la consulta desde Disponibles: la venta del evento es suya. */
  vendedorUserId?: number | null;
  /** Cuándo la tomó de Disponibles quien la tiene ahora. */
  tomadoEn?: Date | null;
  /** Si para esta hora no le escribió al cliente, vuelve a Disponibles (null: ya contestó). */
  liberarSiSinRespuestaEn?: Date | null;
};

export type ParcheChat = Partial<EstadoChat>;

export type ResultadoRegla = {
  parche: ParcheChat;
  /** Mensaje de sistema a registrar en el chat; ausente si no hay nada que contar. */
  sistema?: { texto: string };
};

export const VENTANA_HORAS = 24;
const HORA_MS = 3_600_000;

/**
 * §3 "atiendeElBot": true si `estado === BOT`, o si `estado === HUMANO`, sin asignado y con la
 * pausa REGISTRADA y vencida. Un chat TOMADO por alguien nunca vuelve solo al bot. Un HUMANO sin
 * asignado y sin pausa registrada es un dato incompleto: ante la duda NO contesta el bot (a falla,
 * callar es más seguro que pisar a una persona).
 */
export function atiendeElBot(chat: EstadoChat, ahora: Date): boolean {
  if (chat.botExcluido) return false;
  if (chat.estado === "BOT") return true;
  if (chat.estado !== "HUMANO") return false;
  if (chat.asignadoUserId !== null) return false;
  if (!chat.botPausadoHasta) return false;
  return chat.botPausadoHasta.getTime() <= ahora.getTime();
}

/**
 * §3 "Ventana de 24 h": se puede mandar texto libre sólo si el último mensaje del cliente es de
 * hace menos de 24 h. Fuera de la ventana el panel avisa (plantillas de Meta: etapa posterior).
 */
export function puedeResponderLibre(chat: Pick<EstadoChat, "ultimoEntranteEn">, ahora: Date): boolean {
  if (!chat.ultimoEntranteEn) return false;
  return ahora.getTime() - chat.ultimoEntranteEn.getTime() < VENTANA_HORAS * HORA_MS;
}

/**
 * §3 "Un mensaje entrante a un chat RESUELTO lo reabre en BOT (o HUMANO si tenía asignado)".
 * Siempre marca la hora del entrante (base de la ventana de 24 h). Sumar `noLeidos` y mover
 * `ultimoMensajeEn` lo hace quien registra, no las reglas.
 */
export function alEntrante(chat: EstadoChat, ahora: Date): ResultadoRegla {
  const parche: ParcheChat = { ultimoEntranteEn: ahora };
  if (chat.estado !== "RESUELTO") return { parche };
  parche.estado = chat.asignadoUserId !== null ? "HUMANO" : "BOT";
  parche.resueltoPorUserId = null;
  return { parche, sistema: { texto: "Se reabrió con un mensaje nuevo" } };
}

/** "#bot" solo, o seguido de un espacio y más texto (no "#botella"). */
const COMANDO_BOT = /^#bot(\s|$)/i;

/**
 * §3 "Respuesta desde el celular (eco)": `HUMANO` y `botPausadoHasta = ahora + pausaBotHoras`, sin
 * cambiar el asignado. Si el texto empieza con "#bot": vuelve a `BOT`, sin pausa ni asignado, y se
 * registra el SISTEMA "Devuelto al bot desde el celular".
 */
export function alEco(chat: EstadoChat, ahora: Date, texto: string | null | undefined, pausaBotHoras: number): ResultadoRegla {
  if (texto && COMANDO_BOT.test(texto.trim())) {
    return {
      // Como «Devolver al bot»: sale de Disponibles (si no, con el bot atendiendo volvería a aparecer ahí).
      parche: { estado: "BOT", botPausadoHasta: null, asignadoUserId: null, motivoPase: null, liberarSiSinRespuestaEn: null },
      sistema: { texto: "Devuelto al bot desde el celular" },
    };
  }
  const parche: ParcheChat = { estado: "HUMANO", botPausadoHasta: new Date(ahora.getTime() + pausaBotHoras * HORA_MS) };
  // Una persona escribió desde el celular en un chat cerrado: se reabre (queda constancia).
  if (chat.estado === "RESUELTO") return { parche, sistema: { texto: "Se reabrió desde el celular" } };
  return { parche };
}

/** §3 "Tomar (panel)": `HUMANO`, asignado a quien toma, sin pausa. `nombre` es la etiqueta del usuario. */
export function alTomar(_chat: EstadoChat, userId: number, nombre: string): ResultadoRegla {
  return {
    parche: { estado: "HUMANO", asignadoUserId: userId, botPausadoHasta: null, liberarSiSinRespuestaEn: null },
    sistema: { texto: `${nombre} tomó el chat` },
  };
}

/** §3 "Devolver al bot": `BOT`, sin asignado (y sin pausa pendiente). */
export function alDevolver(_userId: number, nombre: string): ResultadoRegla {
  return {
    parche: { estado: "BOT", asignadoUserId: null, botPausadoHasta: null, motivoPase: null, liberarSiSinRespuestaEn: null },
    sistema: { texto: `${nombre} devolvió el chat al bot` },
  };
}

/**
 * §3 "Resolver": `RESUELTO`, sin asignado ni pausa. Resolver es terminar la atención: el próximo
 * mensaje del cliente reabre el chat en `BOT` (si no, el bot quedaba callado para siempre con
 * quien alguna vez se tomó el chat).
 */
export function alResolver(userId: number, nombre: string): ResultadoRegla {
  return {
    parche: { estado: "RESUELTO", asignadoUserId: null, botPausadoHasta: null, resueltoPorUserId: userId, motivoPase: null, liberarSiSinRespuestaEn: null },
    sistema: { texto: `${nombre} marcó el chat como resuelto` },
  };
}

/**
 * §3 "Responder desde el panel sin haber tomado el chat lo toma automáticamente". Si el chat ya
 * es de quien responde, no cambia nada.
 */
export function alResponderDesdePanel(chat: EstadoChat, userId: number, nombre: string): ResultadoRegla {
  if (chat.estado === "HUMANO" && chat.asignadoUserId === userId) return { parche: {} };
  return alTomar(chat, userId, nombre);
}

/** Minutos tras los que un mensaje que sigue PENDIENTE se muestra como INCIERTO. */
export const MINUTOS_PENDIENTE_INCIERTO = 2;

/**
 * Estado que la pantalla muestra de un mensaje saliente: un PENDIENTE de hace más de 2 minutos
 * quedó sin confirmar (el envío pudo salir o no) y se muestra "INCIERTO". El resto, tal cual.
 */
export function estadoVisible(mensaje: { estadoEnvio: string; createdAt: Date }, ahora: Date): string {
  if (mensaje.estadoEnvio !== "PENDIENTE") return mensaje.estadoEnvio;
  return ahora.getTime() - mensaje.createdAt.getTime() > MINUTOS_PENDIENTE_INCIERTO * 60_000 ? "INCIERTO" : "PENDIENTE";
}

/** Excluir (o volver a incluir) el número del bot. Nunca cambia quién atiende el chat. */
export function alExcluirDelBot(excluir: boolean, nombre: string): ResultadoRegla {
  return {
    parche: { botExcluido: excluir },
    sistema: { texto: excluir ? `${nombre} marcó que el bot no atienda este número` : `${nombre} volvió a dejar que el bot atienda este número` },
  };
}

/** A quién se deriva un chat: una persona del equipo (con Gestionar) o el bot. */
export type DestinoDerivar = { tipo: "persona"; userId: number; nombre: string } | { tipo: "bot" };

/**
 * Derivar un chat (diseño 2026-11-24 §5.3). A una persona: `HUMANO` y asignado a ella. Al bot: lo
 * mismo que devolver. Devuelve `null` si ya estaba así o si se lo quiere dar al bot con el número
 * excluido (el bot nunca lo atendería). Un chat RESUELTO derivado queda abierto.
 */
export function alDerivar(chat: EstadoChat, destino: DestinoDerivar, quien: string): ResultadoRegla | null {
  if (destino.tipo === "bot") {
    if (chat.botExcluido) return null;
    // Una consulta en Disponibles ya la atiende el bot, pero derivarla al bot la saca de ahí.
    if (chat.estado === "BOT" && chat.asignadoUserId === null && chat.motivoPase !== "EVENTO") return null;
    return {
      parche: { estado: "BOT", asignadoUserId: null, botPausadoHasta: null, resueltoPorUserId: null, motivoPase: null, liberarSiSinRespuestaEn: null },
      sistema: { texto: `${quien} se lo derivó al bot` },
    };
  }
  if (chat.estado === "HUMANO" && chat.asignadoUserId === destino.userId) return null;
  return {
    parche: { estado: "HUMANO", asignadoUserId: destino.userId, botPausadoHasta: null, resueltoPorUserId: null, liberarSiSinRespuestaEn: null },
    sistema: { texto: `${quien} se lo derivó a ${destino.nombre}` },
  };
}

/* Consultas de eventos «Disponibles» (diseño `2026-12-21-bandeja-ventas-eventos-design.md`): el bot
 * las deja libres y cada persona del equipo toma las que quiere. */

/** Horas que tiene quien toma una consulta para escribirle al cliente antes de que se libere. */
export const HORAS_PARA_LIBERAR = 24;

/**
 * Libre para que la tome cualquiera: pase por evento y sin asignado. Desde el 21/12 la marca el bot
 * mientras sigue atendiendo (`BOT`); también cuenta la forma vieja (`HUMANO` sin pausa: con pausa
 * registrada alguien contestó desde el celular, y al vencer vuelve el bot), así no desaparece nada.
 */
export function esDisponible(chat: EstadoChat): boolean {
  if (chat.motivoPase !== "EVENTO" || chat.asignadoUserId !== null) return false;
  return chat.estado === "BOT" || (chat.estado === "HUMANO" && chat.botPausadoHasta == null);
}

/**
 * El bot marca una consulta de evento como disponible para el equipo y SIGUE atendiendo (cambio del
 * 21/12): el chat queda en `BOT`, sin asignado, y aparece en Disponibles hasta que alguien la tome.
 * Sólo si el bot la está atendiendo; si no, `null`. Si ya estaba marcada no cambia nada del chat
 * (parche vacío) pero deja «Pendiente para el equipo: <motivo>», así el equipo ve lo que quedó sin
 * resolver. El llamador trunca `motivo` a 300.
 */
export function alMarcarDisponible(chat: EstadoChat, motivo: string, ahora: Date): ResultadoRegla | null {
  if (chat.asignadoUserId !== null || !atiendeElBot(chat, ahora)) return null;
  if (chat.motivoPase === "EVENTO") return { parche: {}, sistema: { texto: `Pendiente para el equipo: ${motivo}` } };
  return {
    parche: { estado: "BOT", botPausadoHasta: null, motivoPase: "EVENTO", tomadoEn: null, liberarSiSinRespuestaEn: null },
    sistema: { texto: `El bot marcó la consulta como disponible para el equipo: ${motivo}` },
  };
}

/**
 * Tomar desde Disponibles: queda a nombre de quien toma, como vendedora, con el plazo corriendo.
 * Si ya es suya no cambia nada (volver a tocar no estira el plazo).
 */
export function alTomarDisponible(
  chat: EstadoChat,
  userId: number,
  nombre: string,
  ahora: Date,
  nombreDe: (id: number) => string,
): ResultadoRegla | { error: string } {
  if (chat.asignadoUserId === userId) return { parche: {} };
  if (chat.asignadoUserId !== null) return { error: `Ya la tomó ${nombreDe(chat.asignadoUserId)}` };
  return {
    parche: {
      ...alTomar(chat, userId, nombre).parche,
      tomadoEn: ahora,
      vendedorUserId: userId,
      liberarSiSinRespuestaEn: new Date(ahora.getTime() + HORAS_PARA_LIBERAR * HORA_MS),
    },
    sistema: { texto: `${nombre} tomó la consulta` },
  };
}

/**
 * Vuelve a Disponibles: deja de ser de alguien (también como vendedora) y la vuelve a atender el bot
 * mientras nadie la toma. `motivoPase` queda.
 */
function volverADisponible(texto: string): ResultadoRegla {
  return {
    parche: { estado: "BOT", asignadoUserId: null, botPausadoHasta: null, tomadoEn: null, liberarSiSinRespuestaEn: null, vendedorUserId: null },
    sistema: { texto },
  };
}

/** Quien la tomó la suelta. */
export function alSoltar(_userId: number, nombre: string): ResultadoRegla {
  return volverADisponible(`${nombre} soltó la consulta`);
}

/** Se cumplió el plazo sin que le escribiera al cliente. */
export function alLiberarPorTiempo(nombre: string): ResultadoRegla {
  return volverADisponible(`Volvió a Disponibles: ${nombre} no le escribió en ${HORAS_PARA_LIBERAR} h`);
}

/** Quien la tomó le escribió al cliente desde la Bandeja: se apaga el plazo. */
export function alResponderVendedora(chat: EstadoChat, userId: number): ParcheChat {
  return chat.asignadoUserId === userId && chat.liberarSiSinRespuestaEn ? { liberarSiSinRespuestaEn: null } : {};
}
