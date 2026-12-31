/**
 * «Misma foto para todos»: el fotógrafo marca los pedidos de un curso, elige la grupal en el
 * primero y la misma foto se aplica a los demás. La lista vive en `sessionStorage` mientras dura.
 */

import { armarCola } from "./cola-de-eleccion";

export const MISMA_FOTO_KEY = "clf:misma-foto";

export type ListaMismaFoto = { packs: number[]; cursos: string[] };

export function leerListaMismaFoto(raw: string | null | undefined): ListaMismaFoto | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { packs?: unknown; cursos?: unknown };
    const packs = armarCola(Array.isArray(v.packs) ? v.packs.filter((x): x is number => typeof x === "number") : []);
    const cursos = Array.isArray(v.cursos) ? v.cursos.filter((x): x is string => typeof x === "string") : [];
    return packs.length ? { packs, cursos } : null;
  } catch {
    return null;
  }
}

/** La foto que se aplica a los demás: la del lugar grupal o, si todos los lugares llevan la misma, esa. */
export function fotoParaTodos(grupalElegida: number | null, elegidas: Array<number | null>): number | null {
  if (grupalElegida != null) return grupalElegida;
  const ids = elegidas.filter((x): x is number => x != null);
  if (ids.length === 0 || ids.length !== elegidas.length) return null;
  return ids.every((id) => id === ids[0]) ? ids[0] : null;
}

/** De a cuántos se mandan al servidor (el mismo tope que acepta la API). */
export function enTandas<T>(items: T[], tamano: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += tamano) out.push(items.slice(i, i + tamano));
  return out;
}
