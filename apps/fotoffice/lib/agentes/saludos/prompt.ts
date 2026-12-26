import { fechaLegible } from "../../equipo/fechas";
import type { ResultadoParseo } from "../claude";
import { extraerJson } from "../periodista/salida";
import type { TipoSaludo } from "./clasificar";
import { motivoDelSaludo } from "./mensaje";

/** Lo que se le pide a Claude para escribir (o corregir) un saludo. Módulo PURO. */

export const MAX_LARGO_SALUDO = 1000;

export type DatosSaludo = { tipo: TipoSaludo; numero: number; nombre: string; trabajo: string; fecha: string };

/** «Lo que aprendimos»: las últimas correcciones pedidas a saludos y los últimos textos aprobados. */
export type Aprendido = { correcciones: string[]; aprobados: string[] };

export type EntradaRedaccion = {
  /** El nombre comercial del estudio (firma el saludo). */
  estudio: string;
  datos: DatosSaludo;
  aprendido: Aprendido;
  /** Sólo al corregir: el texto de ahora y lo que pidió quien lo revisa. */
  correccion?: { textoActual: string; pedido: string };
};

export function sistemaDeSaludos(estudio: string): string {
  return [
    `Sos quien escribe los saludos de ${estudio}, un estudio de fotografía y video de Argentina.`,
    "Cada año saludamos por WhatsApp a las parejas cuya boda fotografiamos en su aniversario y a las chicas cuyo XV hicimos en su cumpleaños.",
    "Escribí un mensaje de WhatsApp corto (2 a 4 oraciones, menos de 400 caracteres), cálido y cercano, en español rioplatense (vos, no tú).",
    "Nombrá a quien saludás por su nombre de pila y el número (aniversario o años que cumple). Podés recordar con cariño el día que compartimos.",
    `No vendas nada, no ofrezcas descuentos ni pongas enlaces. A lo sumo un emoji. Firmá al final: «${estudio}».`,
    'Contestá SOLO un bloque ```json con la forma {"texto": "…"}.',
  ].join("\n");
}

function contexto(d: DatosSaludo): string {
  const lineas =
    d.tipo === "XV"
      ? [
          `Cumpleaños de una chica a la que le hicimos el XV: ${motivoDelSaludo(d.tipo, d.numero)}.`,
          `Contacto que tenemos cargado: ${d.nombre}. Puede ser ella o un familiar (casi siempre la mamá o el papá).`,
          `Nombre del trabajo en el estudio: ${d.trabajo}. El nombre de la quinceañera suele estar ahí.`,
          "Si el contacto no es ella, el saludo va dirigido a la familia, por el cumpleaños de ella (nombrala si sabés su nombre).",
        ]
      : [
          `Aniversario de casados de una pareja cuya boda hicimos: ${motivoDelSaludo(d.tipo, d.numero)}.`,
          `Contacto: ${d.nombre}.`,
          `Nombre del trabajo en el estudio: ${d.trabajo}.`,
        ];
  return [...lineas, `El día del saludo: ${fechaLegible(d.fecha)}.`].join("\n");
}

function lecciones(a: Aprendido): string | null {
  if (a.correcciones.length === 0 && a.aprobados.length === 0) return null;
  const lineas = ["Lo que aprendimos de saludos anteriores (respetalo):"];
  if (a.correcciones.length) lineas.push("Correcciones que pidieron:", ...a.correcciones.map((c) => `- ${c}`));
  if (a.aprobados.length) lineas.push("Saludos que se aprobaron (el tono que gusta, no los copies):", ...a.aprobados.map((t) => `- «${t}»`));
  return lineas.join("\n");
}

export function pedidoDeSaludo(e: EntradaRedaccion): string {
  const partes = [contexto(e.datos), lecciones(e.aprendido)];
  if (e.correccion) {
    partes.push(
      `El saludo de ahora:\n«${e.correccion.textoActual}»`,
      `Reescribilo siguiendo este pedido de quien lo revisa: ${e.correccion.pedido}`,
    );
  } else {
    partes.push("Escribí el saludo.");
  }
  return partes.filter((p): p is string => Boolean(p)).join("\n\n");
}

export function parsearSaludo(texto: string): ResultadoParseo<string> {
  const json = extraerJson(texto) as { texto?: unknown } | undefined;
  const saludo = typeof json?.texto === "string" ? json.texto.trim() : "";
  if (!saludo) return { ok: false, error: 'falta el campo "texto"' };
  if (saludo.length > MAX_LARGO_SALUDO) return { ok: false, error: `el saludo pasa de ${MAX_LARGO_SALUDO} caracteres` };
  return { ok: true, valor: saludo };
}
