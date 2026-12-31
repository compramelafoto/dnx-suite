/**
 * Textos y botones de los avisos del vigía por Telegram. Módulo PURO. Lo que escribió el cliente y
 * lo que redactó Claude van siempre escapados (`parse_mode: HTML`).
 */
import type { BotonTelegram, TecladoTelegram } from "@/lib/telegram/api";
import { textoDeEspera } from "../bandeja/espera";
import { escapar } from "../bandeja/telegram-puro";
import { diaYMinuto, fechaLegible, horaLegible, sumarDias } from "../equipo/fechas";
import type { TipoAvisoChat } from "./reglas";
import { tieneHuecos } from "./textos";

export const PREFIJO_VIGIA = "vg:";
/** Lo máximo que admite Telegram en un mensaje. */
const LARGO_MAXIMO = 4096;

export type DatosTarjeta = {
  nombre: string;
  desde: Date;
  cierre: Date | null;
  ahora: Date;
  resumen: string | null;
  propuesta: string | null;
  tipo: TipoAvisoChat;
};

const minutosDesde = (desde: Date, ahora: Date) => Math.max(0, Math.floor((ahora.getTime() - desde.getTime()) / 60_000));

/** «hoy a las 18:30», «mañana a las 11:20» o la fecha. */
export function cuando(instante: Date, ahora: Date): string {
  const { fecha, minuto } = diaYMinuto(instante);
  const hoy = diaYMinuto(ahora).fecha;
  const dia = fecha === hoy ? "hoy" : fecha === sumarDias(hoy, 1) ? "mañana" : `el ${fechaLegible(fecha)}`;
  return `${dia} a las ${horaLegible(minuto)}`;
}

function encabezado(d: DatosTarjeta): string[] {
  const l = [`${d.tipo === "CIERRE" ? "⏰" : "💬"} <b>${escapar(d.nombre)}</b> ${textoDeEspera(minutosDesde(d.desde, d.ahora))}`];
  if (d.resumen) l.push(escapar(d.resumen));
  if (d.cierre) l.push(`${d.tipo === "CIERRE" ? "Último aviso: la" : "La"} ventana para escribirle cierra ${cuando(d.cierre, d.ahora)}.`);
  return l;
}

const paraCopiar = (texto: string) => ["", "Respuesta propuesta:", `<code>${escapar(texto)}</code>`];

/** El aviso de un chat propio, con la respuesta para aprobar. */
export function tarjetaPropia(d: DatosTarjeta): string {
  const l = encabezado(d);
  if (d.propuesta) l.push(...paraCopiar(d.propuesta));
  if (d.propuesta && tieneHuecos(d.propuesta)) l.push("", "Falta completar lo que está entre corchetes.");
  l.push("", `<i>${d.propuesta ? "Para mandar otro texto" : "Para responderle"}, citá este mensaje.</i>`);
  return l.join("\n");
}

/** Lo que Daniel recibe de un chat que no es suyo: el último aviso, o el de alguien sin Telegram. */
export function tarjetaAjena(d: DatosTarjeta & { responsable: string | null; motivo: "CIERRE" | "SIN_TELEGRAM" }): string {
  const l = encabezado(d);
  if (d.motivo === "SIN_TELEGRAM") l.push(`Le toca a ${escapar(d.responsable ?? "atención al público")}, pero no le pudimos avisar por Telegram.`);
  else l.push(d.responsable ? `Lo tiene ${escapar(d.responsable)}.` : "No lo tiene nadie.");
  if (d.propuesta) l.push(...paraCopiar(d.propuesta));
  return l.join("\n");
}

/** Lo que recibe Sabi o Cami: contestan desde el celular, así que la respuesta va para copiar. */
export function avisoPersona(d: DatosTarjeta): string {
  const l = encabezado(d);
  if (d.propuesta) l.push(...paraCopiar(d.propuesta), "", "<i>Tocá el texto para copiarlo. Revisalo antes de mandarlo.</i>");
  return l.join("\n");
}

export type RenglonDeLista = { nombre: string; desde: Date; detalle: string | null; url: string };

/** Muchos avisos juntos, en un solo mensaje. */
export function lista(items: readonly RenglonDeLista[], ahora: Date): string {
  const titulo = `📋 <b>${items.length} clientes esperan respuesta</b>`;
  const renglones: string[] = [];
  let largo = titulo.length + 60;
  for (const i of items) {
    const r = `• <a href="${escapar(i.url)}">${escapar(i.nombre)}</a> ${textoDeEspera(minutosDesde(i.desde, ahora))}${i.detalle ? ` (${escapar(i.detalle)})` : ""}`;
    if (largo + r.length + 1 > LARGO_MAXIMO) break;
    renglones.push(r);
    largo += r.length + 1;
  }
  const faltan = items.length - renglones.length;
  return [titulo, "", ...renglones, ...(faltan > 0 ? [`… y ${faltan} más en la Bandeja.`] : [])].join("\n");
}

const abrir = (url: string): BotonTelegram[] => [{ text: "Abrir en FOTOFFICE", url }];

export function botonesPropia(p: { propuestaId: string | null; chatId: string; faltanDatos: boolean; url: string }): TecladoTelegram {
  const pasar: BotonTelegram = { text: "Pasar a…", callback_data: `bj:dv:${p.chatId}` };
  if (!p.propuestaId) return { inline_keyboard: [[pasar], abrir(p.url)] };
  const b = (text: string, accion: "e" | "c" | "n"): BotonTelegram => ({ text, callback_data: `${PREFIJO_VIGIA}${accion}:${p.propuestaId}` });
  return {
    inline_keyboard: [
      [...(p.faltanDatos ? [] : [b("Enviar", "e")]), b("Corregir", "c")],
      [b("No hace falta", "n"), pasar],
      abrir(p.url),
    ],
  };
}

export function botonesAjena(chatId: string, url: string): TecladoTelegram {
  return { inline_keyboard: [[{ text: "Pasármelo", callback_data: `${PREFIJO_VIGIA}p:${chatId}` }], abrir(url)] };
}

export function botonAbrir(url: string): TecladoTelegram {
  return { inline_keyboard: [abrir(url)] };
}

/** `e` enviar, `c` corregir, `n` no hace falta (id de propuesta); `p` pasármelo (id de chat). */
export type BotonVigia = { accion: "e" | "c" | "n" | "p"; id: string };

export function leerBotonVigia(data: string): BotonVigia | null {
  const m = data.length <= 64 ? /^vg:([ecnp]):([A-Za-z0-9_-]{1,40})$/.exec(data) : null;
  return m ? { accion: m[1] as BotonVigia["accion"], id: m[2] } : null;
}
