/**
 * ¿Qué trabajo del pedido espera la selección que el cliente envió en una galería?
 *
 * Un pedido de XV o boda suele traer dos fotolibros: el de la sesión y el de la fiesta. Cada uno
 * espera la elección de SU galería. Sin un vínculo guardado entre galería y fotolibro, se deduce
 * por el nombre: una galería de sesión alimenta al fotolibro de la sesión; una de la fiesta (o de la
 * cobertura del evento), al de la fiesta.
 *
 * - Un solo candidato: ése (no hay con qué confundirlo).
 * - Varios: el único que es del mismo tipo que la galería (sesión o evento).
 * - Si no se puede saber cuál es, ninguno: mover el equivocado es peor que no mover (el trabajo
 *   queda esperando y alguien lo mueve a mano).
 */

export type TipoDeTrabajo = "SESION" | "EVENTO";

const PALABRAS_SESION = ["sesion", "previa", "book", "exterior", "preboda", "pre boda"];
const PALABRAS_EVENTO = ["fiesta", "evento", "boda", "casamiento", "cobertura", "ceremonia"];

function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ");
}

/** El tipo de un nombre: sesión gana (un «Fotolibro sesión 15 años» no es de la fiesta). */
export function tipoDeNombre(nombre: string | null | undefined): TipoDeTrabajo | null {
  if (!nombre) return null;
  const t = ` ${normalizar(nombre)} `;
  if (PALABRAS_SESION.some((p) => t.includes(` ${p}`))) return "SESION";
  if (PALABRAS_EVENTO.some((p) => t.includes(` ${p}`))) return "EVENTO";
  return null;
}

export function trabajosQueEsperanLaSeleccion(
  galeria: { nombre: string; trabajoDueno: string },
  candidatos: { id: string; nombre: string }[],
): string[] {
  if (candidatos.length <= 1) return candidatos.map((c) => c.id);
  const tipo = tipoDeNombre(galeria.nombre) ?? tipoDeNombre(galeria.trabajoDueno);
  if (!tipo) return [];
  const delMismoTipo = candidatos.filter((c) => tipoDeNombre(c.nombre) === tipo);
  return delMismoTipo.length === 1 ? [delMismoTipo[0]!.id] : [];
}
