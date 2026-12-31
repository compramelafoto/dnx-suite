import { primerNombre } from "./mensaje";
import type { DefinicionCuestionario } from "./tipos";

/**
 * Preguntas que usan lo que el cliente ya contestó. Módulo PURO.
 *
 * Una etiqueta puede llevar `{id_de_pregunta|texto si está vacía}`: se reemplaza por el primer nombre
 * que se escribió en esa pregunta. Así el cuestionario de bodas pregunta «WhatsApp de Laura» y
 * «Padres de Lucas» (o de Alexis y Ulises) sin suponer quién es novia y quién novio.
 */

const MARCA = /\{([A-Za-z0-9_-]{1,64})\|([^{}]{0,80})\}/g;

export function personalizarTexto(texto: string, valores: Readonly<Record<string, string | undefined>>): string {
  if (!texto.includes("{")) return texto;
  return texto.replace(MARCA, (_todo, id: string, siVacio: string) => primerNombre(valores[id]) || siVacio);
}

export function personalizarDefinicion(
  definicion: DefinicionCuestionario,
  valores: Readonly<Record<string, string | undefined>>,
): DefinicionCuestionario {
  return {
    secciones: definicion.secciones.map((s) => ({
      ...s,
      titulo: personalizarTexto(s.titulo, valores),
      ...(s.descripcion !== undefined ? { descripcion: personalizarTexto(s.descripcion, valores) } : {}),
      preguntas: s.preguntas.map((p) => ({
        ...p,
        etiqueta: personalizarTexto(p.etiqueta, valores),
        ...(p.descripcion !== undefined ? { descripcion: personalizarTexto(p.descripcion, valores) } : {}),
      })),
    })),
  };
}
