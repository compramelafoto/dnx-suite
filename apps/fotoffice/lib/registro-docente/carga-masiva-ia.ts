import { extraerJson } from "../agentes/periodista/salida";
import type { BloqueUsuario, ResultadoParseo } from "../agentes/claude";
import { loteDeRespuestaIa, MAX_CLASES_POR_CARGA, type LoteCargado } from "./carga-masiva";
export { MAX_ARCHIVOS_CARGA } from "./carga-masiva";

/**
 * El pedido a la IA para armar las unidades y clases a partir de la planificación que la docente
 * ya tiene escrita (PDF, fotos o texto pegado). Módulo PURO. La IA NO inventa: sólo ordena lo que
 * está en el documento; la docente lo revisa como texto antes de crear nada.
 */

export const MAX_TEXTO_CARGA = 120_000;

export type ArchivoCarga = { tipo: "pdf" | "imagen"; mediaType: string; base64: string };

export const SISTEMA_CARGA = `Ayudás a una docente a pasar su planificación anual a un sistema. Te da su planificación (un documento, fotos de su cuaderno o texto pegado) y vos la ordenás en unidades y clases.

Reglas:
- No inventes contenido. Usá sólo lo que está en el material. Si el material no separa clases, armalas a partir de los temas en el orden en que aparecen (un tema o grupo chico de temas por clase).
- Si la docente dice cuántas clases tiene, respetá ese número.
- Los títulos de las clases son cortos (hasta 10 palabras). Los temas van como una lista de frases breves.
- "tarea" y "paraTraer" sólo si el material lo dice para esa clase; si no, null.
- Si hay unidades, ejes o bloques, usalos como unidades con su título (sin "Unidad 1:" adelante). Si no hay, una sola unidad con título null.
- Dejá afuera lo que no es una clase: fundamentación, objetivos generales, criterios de evaluación, bibliografía, datos de la escuela.
- Como máximo ${MAX_CLASES_POR_CARGA} clases en total.
- Respondé SÓLO con un JSON con esta forma, sin texto alrededor:
{"unidades":[{"titulo":"string o null","clases":[{"titulo":"string","temas":["string"],"tarea":"string o null","paraTraer":"string o null"}]}]}`;

export function armarPedidoCarga(d: { texto: string | null; indicaciones: string | null; archivos: ArchivoCarga[] }): BloqueUsuario[] {
  const bloques: BloqueUsuario[] = d.archivos.map((a) =>
    a.tipo === "pdf"
      ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: a.base64 } }
      : {
          type: "image",
          source: { type: "base64", media_type: a.mediaType as "image/jpeg" | "image/png" | "image/webp" | "image/gif", data: a.base64 },
        },
  );
  const partes: string[] = [];
  if (d.texto?.trim()) partes.push(`Planificación escrita por la docente:\n"""\n${d.texto.trim().slice(0, MAX_TEXTO_CARGA)}\n"""`);
  if (d.archivos.length) partes.push(d.archivos.length === 1 ? "La planificación está en el archivo de arriba." : "La planificación está en los archivos de arriba, en orden.");
  if (d.indicaciones?.trim()) partes.push(`Lo que pide la docente: ${d.indicaciones.trim().slice(0, 1000)}`);
  partes.push("Ordená la planificación en unidades y clases y respondé con el JSON.");
  bloques.push({ type: "text", text: partes.join("\n\n") });
  return bloques;
}

export function parsearLoteIa(texto: string): ResultadoParseo<LoteCargado> {
  const json = extraerJson(texto);
  if (json === undefined) return { ok: false, error: "no encontré un JSON válido en la respuesta" };
  const lote = loteDeRespuestaIa(json);
  if (!lote) return { ok: false, error: 'el JSON tiene que tener "unidades" con al menos una clase con "titulo"' };
  return { ok: true, valor: lote };
}
