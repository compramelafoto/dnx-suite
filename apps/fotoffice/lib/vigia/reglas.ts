/**
 * Reglas del vigía: qué chat espera a una persona y qué aviso toca
 * (§5 del diseño `2026-12-27-conector-fotoffice-con-vigia-design.md`). Módulo PURO.
 */
import { VENTANA_HORAS } from "../bandeja/reglas";
import { diaYMinuto, medianocheArgentina, sumarDias } from "../equipo/fechas";

const MINUTO_MS = 60_000;
const HORA_MS = 60 * MINUTO_MS;

/** Minutos sin respuesta para el primer aviso. */
export const MINUTOS_PRIMER_AVISO = 60;
/** Horas antes del cierre de la ventana para el último. */
export const HORAS_ANTES_DEL_CIERRE = 3;
const DESDE_MIN = 8 * 60;
const HASTA_MIN = 22 * 60;
/** A esta hora se avisa lo que cierra de noche. */
const NOCHE_MIN = 21 * 60;
/** Una ventana que cierra antes de esta hora no llega a avisarse a la mañana con tiempo. */
const MANIANA_HORAS = 9;

export type TipoAvisoChat = "ESPERA" | "CIERRE";

/** Lo mínimo del chat que las reglas necesitan. */
export type ChatVigia = {
  id: string;
  estado: string;
  asignadoUserId: number | null;
  botPausadoHasta: Date | null;
  botExcluido: boolean;
  marca: string | null;
  motivoPase: string | null;
  ultimoEntranteEn: Date | null;
  ultimoMensajeEn: Date;
  /** Cuándo el bot se lo dejó por última vez a una persona. */
  paseEn: Date | null;
  /** El último mensaje al cliente escrito por alguien del equipo (panel o celular). */
  ultimaPersonaEn: Date | null;
};

const TEXTOS_DE_PASE = ["El bot pasó el chat a una persona", "El bot marcó la consulta como disponible", "Pendiente para el equipo"];

/** Si un mensaje de sistema es de los que deja el bot cuando necesita a una persona. */
export function esTextoDePase(texto: string | null): boolean {
  return texto !== null && TEXTOS_DE_PASE.some((t) => texto.startsWith(t));
}

/**
 * Desde cuándo un cliente espera a una persona, o null si no espera. Dos motivos: lo último es del
 * cliente, o el bot se lo dejó a una persona y nadie del equipo le escribió desde entonces (al
 * derivar, el bot le escribe al cliente y eso solo no es una respuesta).
 */
export function esperaDesde(c: ChatVigia, ahora: Date): Date | null {
  if (c.estado === "RESUELTO" || c.marca === "CLF" || c.botExcluido || !c.ultimoEntranteEn) return null;
  const esEvento = c.motivoPase === "EVENTO";
  if (c.ultimoEntranteEn.getTime() >= c.ultimoMensajeEn.getTime()) {
    // Al bot se le da tiempo de contestar: un BOT mudo por una hora es una falla y necesita a alguien.
    const loAtiendeElBot = c.estado === "BOT" && !esEvento;
    if (loAtiendeElBot && ahora.getTime() - c.ultimoEntranteEn.getTime() < MINUTOS_PRIMER_AVISO * MINUTO_MS) return null;
    return c.ultimoEntranteEn;
  }
  const loTieneUnaPersona = c.estado === "HUMANO" || esEvento;
  if (!loTieneUnaPersona || !c.paseEn) return null;
  return c.ultimaPersonaEn && c.ultimaPersonaEn.getTime() > c.paseEn.getTime() ? null : c.paseEn;
}

/** Hasta cuándo se le puede escribir texto libre al cliente. */
export function cierreDeVentana(ultimoEntranteEn: Date | null): Date | null {
  return ultimoEntranteEn ? new Date(ultimoEntranteEn.getTime() + VENTANA_HORAS * HORA_MS) : null;
}

export function enHorarioDeAvisos(ahora: Date): boolean {
  const { minuto } = diaYMinuto(ahora);
  return minuto >= DESDE_MIN && minuto < HASTA_MIN;
}

/** Qué aviso corresponde ahora. `VENCIDA`: ya no se puede escribir texto libre, va a «para contactar». */
export function avisoQueToca(p: { desde: Date; cierre: Date | null; ahora: Date }): TipoAvisoChat | "VENCIDA" | null {
  const { desde, cierre, ahora } = p;
  if (!cierre || cierre.getTime() <= ahora.getTime()) return "VENCIDA";
  if (!enHorarioDeAvisos(ahora)) return null;

  const { fecha, minuto } = diaYMinuto(ahora);
  const maniana = medianocheArgentina(sumarDias(fecha, 1)).getTime() + MANIANA_HORAS * HORA_MS;
  if (minuto >= NOCHE_MIN && cierre.getTime() <= maniana) return "CIERRE";

  const falta = cierre.getTime() - ahora.getTime();
  const esperoBastante = ahora.getTime() - desde.getTime() >= MINUTOS_PRIMER_AVISO * MINUTO_MS;
  if (falta <= HORAS_ANTES_DEL_CIERRE * HORA_MS && (esperoBastante || falta <= HORA_MS)) return "CIERRE";
  return esperoBastante ? "ESPERA" : null;
}
