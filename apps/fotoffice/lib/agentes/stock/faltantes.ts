/**
 * Lo que el equipo anota que falta: cuándo dos anotaciones son la misma y qué pide la gente que no
 * está cargado como producto. Módulo PURO (spec 2026-12-31-agente-stock-y-compras).
 */
import { hoyArgentina, sumarDias } from "../../equipo/fechas";

export type MotivoFaltante = "POCO" | "AGOTADO" | "PEDIDO_SIN_STOCK";

/** El texto libre de lo que falta, como mucho (en «Falta algo» y en `/falta`, que lo recorta). */
export const MAX_TEXTO_FALTANTE = 80;

export type FaltanteCorto = {
  id?: string;
  productId?: string | null;
  texto?: string | null;
  motivo: MotivoFaltante;
  userId: number | null;
  creadoEn: Date;
};

export type FaltanteNuevo = Pick<FaltanteCorto, "productId" | "texto" | "motivo" | "userId">;

const DIAS_DE_DEMANDA = 30;

/** Minúsculas, sin acentos y con los espacios juntados: para comparar lo que se escribió a mano. */
export function normalizarTexto(t: string): string {
  return t.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * La anotación de hoy (día de Argentina) que dice lo mismo que la nueva: la misma persona, el mismo
 * motivo y el mismo producto o, si no hay producto, el mismo texto.
 */
export function buscarRepetido(nuevo: FaltanteNuevo, delDia: FaltanteCorto[], ahora: Date = new Date()): FaltanteCorto | undefined {
  const hoy = hoyArgentina(ahora);
  const texto = normalizarTexto(nuevo.texto ?? "");
  return delDia.find(
    (f) =>
      f.motivo === nuevo.motivo &&
      f.userId === nuevo.userId &&
      hoyArgentina(f.creadoEn) === hoy &&
      (nuevo.productId ? f.productId === nuevo.productId : !f.productId && normalizarTexto(f.texto ?? "") === texto),
  );
}

export function esRepetido(nuevo: FaltanteNuevo, delDia: FaltanteCorto[], ahora: Date = new Date()): boolean {
  return buscarRepetido(nuevo, delDia, ahora) !== undefined;
}

/**
 * Lo que pidieron varias veces en los últimos 30 días y no está cargado como producto. El texto es
 * el de la primera aparición en la lista.
 */
export function demandaSinCargar(faltantes: FaltanteCorto[], minimoVeces = 3, ahora: Date = new Date()): { texto: string; veces: number }[] {
  const desde = sumarDias(hoyArgentina(ahora), -DIAS_DE_DEMANDA);
  const grupos = new Map<string, { texto: string; veces: number }>();
  for (const f of faltantes) {
    if (f.motivo !== "PEDIDO_SIN_STOCK" || f.productId || !f.texto || hoyArgentina(f.creadoEn) < desde) continue;
    const clave = normalizarTexto(f.texto);
    const grupo = grupos.get(clave);
    if (grupo) grupo.veces += 1;
    else grupos.set(clave, { texto: f.texto.replace(/\s+/g, " ").trim(), veces: 1 });
  }
  return [...grupos.values()].filter((g) => g.veces >= minimoVeces).sort((a, b) => b.veces - a.veces);
}

/** El botón «Falta algo» sólo tiene sentido con los agentes en marcha y alguien que responda por Stock. */
export function mostrarFaltaAlgo({ vigentes, responsableUserId }: { vigentes: boolean; responsableUserId: number | null }): boolean {
  return vigentes && responsableUserId !== null;
}
