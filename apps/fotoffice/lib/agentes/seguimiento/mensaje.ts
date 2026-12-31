import type { Plantilla } from "@/lib/bandeja/plantilla-meta";
import { sugerirValores, validarValores } from "@/lib/bandeja/plantillas-puro";
import type { TecladoTelegram } from "@/lib/telegram/api";
import { escaparHtml } from "../periodista/mensaje";

/**
 * Lo que dice un seguimiento de consulta: la plantilla de Meta, el texto con el enlace y el mensaje de
 * Telegram para la vendedora. Módulo PURO. El enlace al presupuesto lo agrega siempre este código,
 * nunca Claude.
 * Botones: `sc:a:<id>` Aprobar, `sc:p:<id>` Seguir 7 días más (paso 3) y `sc:d:<id>` Descartar.
 */

export const PLANTILLAS_SEGUIMIENTO = { 1: "seguimiento_cotizacion", 2: "segundo_seguimiento_cotizacion" } as const;

/**
 * Los valores son los mismos que propone la Bandeja para `seguimiento_cotizacion` (las dos plantillas
 * tienen las mismas variables). `null` si falta algún dato: Meta no acepta un valor vacío.
 */
export function plantillaDeSeguimiento(
  paso: 1 | 2,
  x: { nombre: string | null; categoria: string | null; rutaPresupuesto: string },
): Plantilla | null {
  const sugeridos = sugerirValores(
    { nombre: "seguimiento_cotizacion", variables: 2 },
    { nombre: x.nombre, categoria: x.categoria, fechaEvento: null, proximaCita: null },
  );
  const validos = validarValores(2, sugeridos);
  if (!validos.ok) return null;
  return { nombre: PLANTILLAS_SEGUIMIENTO[paso], idioma: "es_AR", cuerpo: validos.valores, boton: x.rutaPresupuesto };
}

export function textoParaEnviar(textoClaude: string, urlPresupuesto: string): string {
  return textoClaude ? `${textoClaude}\n\n${urlPresupuesto}` : urlPresupuesto;
}

/** Por dónde saldría: texto libre, plantilla de Meta, correo, copiar a mano o (paso 3) una pregunta. */
export type ViaSeguimiento = "TEXTO" | "PLANTILLA" | "CORREO" | "COPIA" | "PREGUNTA";

export type DatosMensajeSeguimiento = {
  paso: 1 | 2 | 3;
  nombre: string;
  categoria: string;
  /** "AAAA-MM-DD". */
  fechaEvento: string | null;
  vio: boolean;
  /** Día argentino "AAAA-MM-DD" en que venció el presupuesto; null si sigue vigente. */
  vencidoEl: string | null;
  /** El texto a enviar (o a copiar) o la plantilla armada. Con `via: "PREGUNTA"` no se muestra. */
  contenido: string;
  via: ViaSeguimiento;
  /** 0 = primera versión; 1, 2… = correcciones. */
  version?: number;
  /** La consulta no tiene dueña: la aprueba la responsable del agente y aprobarla no se la asigna a nadie. */
  sinDuena?: boolean;
};

const TITULOS = {
  1: "Seguimiento para aprobar",
  2: "Segundo seguimiento para aprobar",
  3: "Presupuesto sin respuesta",
};

const PIES: Record<Exclude<DatosMensajeSeguimiento["via"], "PREGUNTA">, string> = {
  TEXTO: "Para corregir, respondé a este mensaje.",
  PLANTILLA: "Sale con el texto fijo aprobado por Meta: no se puede corregir.",
  CORREO: "Sale por correo: no se puede corregir.",
  COPIA: "No sale solo: copiá el mensaje y mandalo por otro lado.",
};

/** La marca de las propuestas de consultas que nadie tomó (Telegram y «Mi día»). */
export const CONSULTA_SIN_DUENA = "Consulta sin dueña";

/** "AAAA-MM-DD" → "dd/mm". Se corta el texto: pasarlo por `Date` podría correr el día. */
const diaMes = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

export function mensajeDeSeguimiento(d: DatosMensajeSeguimiento): string {
  const titulo = d.version ? `${d.paso === 2 ? "Segundo seguimiento" : "Seguimiento"} · versión ${d.version + 1}` : TITULOS[d.paso];
  const cierre = d.via === "PREGUNTA" ? [] : ["", escaparHtml(d.contenido), "", `<i>${PIES[d.via]}</i>`];
  return [
    `📨 <b>${titulo}</b>`,
    ...(d.sinDuena ? [`<b>${CONSULTA_SIN_DUENA}</b> · nadie la tomó todavía: sigue disponible para quien la quiera`] : []),
    escaparHtml(d.nombre),
    `${escaparHtml(d.categoria)}${d.fechaEvento ? ` · ${diaMes(d.fechaEvento)}` : ""}`,
    d.vio ? "Ya vio el presupuesto" : "Todavía no abrió el presupuesto",
    ...(d.vencidoEl ? [`<b>El presupuesto venció el ${diaMes(d.vencidoEl)}</b>`] : []),
    ...cierre,
    ...(d.paso === 3 ? ["", "¿La damos por perdida?", "<i>Para marcarla como perdida, entrá a «Mi día» (pide el motivo).</i>"] : []),
  ].join("\n");
}

/** En el paso 3 no hay nada que enviar: el botón principal pospone. */
export function botonAprobar(paso: 1 | 2 | 3, vencido: boolean, via: ViaSeguimiento): string {
  if (paso === 3) return "🗓 Seguir 7 días más";
  // Sin WhatsApp el botón dice por dónde sale: a mano (aprobar sólo lo anota) o por correo.
  if (via === "COPIA") return vencido ? "🔁 Renovar 15 días · ya lo mandé yo" : "✅ Ya lo mandé yo";
  if (via === "CORREO") return vencido ? "🔁 Renovar 15 días y mandar por correo" : "✅ Aprobar y mandar por correo";
  return vencido ? "🔁 Renovar 15 días y mandar" : "✅ Aprobar y enviar";
}

export function tecladoDeSeguimiento(id: string, paso: 1 | 2 | 3, opciones: { vencido: boolean; via: ViaSeguimiento }): TecladoTelegram {
  return {
    inline_keyboard: [[
      { text: botonAprobar(paso, opciones.vencido, opciones.via), callback_data: `sc:${paso === 3 ? "p" : "a"}:${id}` },
      { text: "❌ Descartar", callback_data: `sc:d:${id}` },
    ]],
  };
}

/** La nota que deja el chat cuando el cliente contesta: la tarea 7 la reconoce y la 9 la escribe. */
export function notaDeContesto(cliente: string, duena: string): string {
  return `${cliente} contestó el seguimiento: pasa a ${duena}`;
}

/** La nota cuando el cliente contesta el seguimiento de una consulta sin dueña: no pasa a nadie. */
export function notaDeContestoSinDuena(cliente: string): string {
  return `${cliente} respondió el seguimiento: la consulta está disponible para tomar`;
}
