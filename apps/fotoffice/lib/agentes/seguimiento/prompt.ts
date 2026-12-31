import { fechaLegible } from "../../equipo/fechas";
import type { ResultadoParseo } from "../claude";
import { extraerJson } from "../periodista/salida";

/**
 * Lo que se le pide a Claude para escribir (o corregir) el seguimiento de una consulta con presupuesto
 * sin respuesta. Sólo se usa con la ventana de 24 h abierta (texto libre). Claude nunca escribe precios
 * ni enlaces: el enlace al presupuesto lo agrega el código. Módulo PURO.
 */

export const MAX_LARGO_SEGUIMIENTO = 500;

export type DatosRedaccionSeguimiento = {
  paso: 1 | 2;
  nombre: string;
  categoria: string;
  /** "AAAA-MM-DD". */
  fechaEvento: string | null;
  /** Cuántas veces vio el presupuesto. */
  vistas: number;
  opcionMasElegida: string | null;
};

/** «Lo que aprendimos»: las últimas correcciones pedidas y los últimos textos aprobados. */
export type Aprendido = { correcciones: string[]; aprobados: string[] };

export type EntradaSeguimiento = {
  /** El nombre comercial del estudio (firma el mensaje). */
  estudio: string;
  datos: DatosRedaccionSeguimiento;
  aprendido: Aprendido;
  /** Sólo al corregir: el texto de ahora y lo que pidió quien lo revisa. */
  anterior?: { texto: string; pedido: string };
};

export function sistemaDeSeguimiento(estudio: string): string {
  return [
    `Sos quien escribe los seguimientos de presupuestos de ${estudio}, un estudio de fotografía y video de Argentina.`,
    "Le escribimos por WhatsApp a personas que nos consultaron, recibieron un presupuesto y todavía no nos respondieron.",
    "Escribí un mensaje corto, de 2 a 4 líneas, cálido y sin presionar, en español rioplatense (vos, no tú). Nombrá a la persona por su nombre de pila.",
    "Escribilo sin precios, montos, descuentos ni promesas de ningún tipo.",
    "Escribilo sin enlaces: el enlace lo agrega el sistema debajo de tu texto.",
    "Paso 1: retomá la propuesta que le mandamos y quedá a disposición.",
    "Paso 2: preguntá si quiere reservar la fecha o si tiene dudas.",
    "Cuántas veces vio el presupuesto es un dato interno para elegir el tono: no le digas que sabemos si lo abrió.",
    "Nunca uses la palabra «plata»: si hace falta, decí «dinero». A lo sumo un emoji.",
    `Firmá al final como el estudio: «${estudio}».`,
    'Contestá SOLO un bloque ```json con la forma {"texto": "…"}.',
  ].join("\n");
}

function contexto(d: DatosRedaccionSeguimiento): string {
  return [
    `Paso ${d.paso} del seguimiento.`,
    `Contacto: ${d.nombre}.`,
    `Tipo de evento: ${d.categoria}.`,
    d.fechaEvento && `Fecha del evento: ${fechaLegible(d.fechaEvento)}.`,
    d.vistas > 0 ? `Vio el presupuesto ${d.vistas} ${d.vistas === 1 ? "vez" : "veces"}.` : "Todavía no abrió el presupuesto.",
    d.opcionMasElegida && `La opción más elegida del presupuesto: ${d.opcionMasElegida}.`,
  ]
    .filter(Boolean)
    .join("\n");
}

function lecciones(a: Aprendido): string | null {
  if (a.correcciones.length === 0 && a.aprobados.length === 0) return null;
  const lineas = ["Lo que aprendimos de seguimientos anteriores (respetalo):"];
  if (a.correcciones.length) lineas.push("Correcciones que pidieron:", ...a.correcciones.map((c) => `- ${c}`));
  if (a.aprobados.length) lineas.push("Mensajes que se aprobaron (el tono que gusta, no los copies):", ...a.aprobados.map((t) => `- «${t}»`));
  return lineas.join("\n");
}

export function pedidoDeSeguimiento(e: EntradaSeguimiento): string {
  const partes = [contexto(e.datos), lecciones(e.aprendido)];
  if (e.anterior) {
    partes.push(`El mensaje de ahora:\n«${e.anterior.texto}»`, `Reescribilo siguiendo este pedido de quien lo revisa: ${e.anterior.pedido}`);
  } else {
    partes.push("Escribí el mensaje.");
  }
  return partes.filter((p): p is string => Boolean(p)).join("\n\n");
}

/**
 * Un precio ("$ 500", "U$S 900", "150 mil", "90k", "150.000"), un porcentaje o un enlace
 * ("http", "www.", un dominio .com/.ar/.net). Las fechas ("15/01", "14.03.2027") y las horas
 * ("18 h") pasan: el separador de miles exige grupos de exactamente tres cifras.
 */
const PROHIBIDOS = [
  /\$\s*\d|%|http/i,
  /U\$S|US\$|\bUSD\b/i,
  /\d+\s*(?:mil|pesos|lucas|k)\b/i,
  /\b\d{1,3}(?:\.\d{3})+\b/,
  /www\.|\.(?:com|ar|net)\b/i,
];

export function parsearSeguimiento(texto: string): ResultadoParseo<string> {
  const json = extraerJson(texto) as { texto?: unknown } | undefined;
  const mensaje = typeof json?.texto === "string" ? json.texto.trim() : "";
  if (!mensaje) return { ok: false, error: 'falta el campo "texto"' };
  if (mensaje.length > MAX_LARGO_SEGUIMIENTO) return { ok: false, error: `el mensaje pasa de ${MAX_LARGO_SEGUIMIENTO} caracteres` };
  if (PROHIBIDOS.some((r) => r.test(mensaje))) return { ok: false, error: "El texto no puede traer precios, descuentos ni enlaces" };
  return { ok: true, valor: mensaje };
}
