import { fechaLegible } from "../../equipo/fechas";
import type { ResultadoParseo } from "../claude";
import { extraerJson } from "../periodista/salida";

/**
 * Lo que se le pide a Claude para escribir (o corregir) un recordatorio de cuota. Claude nunca
 * escribe montos ni datos bancarios: los agrega el código. Módulo PURO.
 */

export const MAX_LARGO_COBRANZA = 600;

export type DatosRedaccionCobranza = {
  paso: 1 | 2;
  nombre: string;
  trabajo: string;
  /** "AAAA-MM-DD". */
  fechaEvento: string | null;
  cuotasPagadas: number;
  cuotasTotales: number;
  diasDeAtraso: number;
};

/** «Lo que aprendimos»: las últimas correcciones pedidas y los últimos textos aprobados. */
export type Aprendido = { correcciones: string[]; aprobados: string[] };

export type EntradaCobranza = {
  /** El nombre comercial del estudio (firma el mensaje). */
  estudio: string;
  datos: DatosRedaccionCobranza;
  aprendido: Aprendido;
  /** Sólo al corregir: el texto de ahora y lo que pidió quien lo revisa. */
  anterior?: { texto: string; pedido: string };
};

export function sistemaDeCobranzas(estudio: string): string {
  return [
    `Sos quien escribe los recordatorios de cuotas de ${estudio}, un estudio de fotografía y video de Argentina.`,
    "Le escribimos por WhatsApp a clientes que tienen una cuota vencida de un trabajo que nos encargaron.",
    "Escribí un mensaje corto, de 3 a 5 líneas, cálido y sin reproche, en español rioplatense (vos, no tú). Nombrá a la persona por su nombre de pila.",
    "Escribilo sin montos, sin números de cuenta, sin CBU/CVU y sin alias: los agrega el sistema debajo de tu texto.",
    "Paso 1: un recordatorio amable, dando por hecho que se le pudo haber pasado.",
    "Paso 2: un segundo aviso más claro, siempre con buen trato, que pide una fecha de pago.",
    "Nunca uses la palabra «plata»: si hace falta, decí «dinero». No pongas enlaces. A lo sumo un emoji.",
    `Firmá al final como el estudio: «${estudio}».`,
    'Contestá SOLO un bloque ```json con la forma {"texto": "…"}.',
  ].join("\n");
}

function contexto(d: DatosRedaccionCobranza): string {
  return [
    `Paso ${d.paso} del reclamo.`,
    `Contacto: ${d.nombre}.`,
    `Nombre del trabajo en el estudio: ${d.trabajo}.`,
    d.fechaEvento && `Fecha del evento: ${fechaLegible(d.fechaEvento)}.`,
    `Cuotas pagadas: ${d.cuotasPagadas} de ${d.cuotasTotales}.`,
    `Lleva ${d.diasDeAtraso} ${d.diasDeAtraso === 1 ? "día" : "días"} de atraso.`,
  ]
    .filter(Boolean)
    .join("\n");
}

function lecciones(a: Aprendido): string | null {
  if (a.correcciones.length === 0 && a.aprobados.length === 0) return null;
  const lineas = ["Lo que aprendimos de recordatorios anteriores (respetalo):"];
  if (a.correcciones.length) lineas.push("Correcciones que pidieron:", ...a.correcciones.map((c) => `- ${c}`));
  if (a.aprobados.length) lineas.push("Mensajes que se aprobaron (el tono que gusta, no los copies):", ...a.aprobados.map((t) => `- «${t}»`));
  return lineas.join("\n");
}

export function pedidoDeCobranza(e: EntradaCobranza): string {
  const partes = [contexto(e.datos), lecciones(e.aprendido)];
  if (e.anterior) {
    partes.push(`El mensaje de ahora:\n«${e.anterior.texto}»`, `Reescribilo siguiendo este pedido de quien lo revisa: ${e.anterior.pedido}`);
  } else {
    partes.push("Escribí el mensaje.");
  }
  return partes.filter((p): p is string => Boolean(p)).join("\n\n");
}

/** Un monto ("$ 500") o un CBU/CVU (22 dígitos seguidos). */
const CIFRAS_PROHIBIDAS = /\$\s*\d|\d{22}/;

export function parsearCobranza(texto: string): ResultadoParseo<string> {
  const json = extraerJson(texto) as { texto?: unknown } | undefined;
  const mensaje = typeof json?.texto === "string" ? json.texto.trim() : "";
  if (!mensaje) return { ok: false, error: 'falta el campo "texto"' };
  if (mensaje.length > MAX_LARGO_COBRANZA) return { ok: false, error: `el mensaje pasa de ${MAX_LARGO_COBRANZA} caracteres` };
  if (CIFRAS_PROHIBIDAS.test(mensaje)) return { ok: false, error: "El texto no puede traer montos ni datos bancarios" };
  return { ok: true, valor: mensaje };
}
