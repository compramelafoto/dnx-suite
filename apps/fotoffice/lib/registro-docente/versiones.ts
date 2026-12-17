import type { TipoConsigna } from "./banco";

export const LETRAS_VERSION = ["A", "B", "C", "D"] as const;
export type LetraVersion = (typeof LETRAS_VERSION)[number];

export type ItemParaVersion = {
  id: string;
  /** null = bloque de texto */
  tipo: TipoConsigna | null;
  opciones: string[] | null;
};

export type ItemEnVersion = {
  id: string;
  /** ordenOpciones[i] = índice original de la opción que va en el lugar i */
  ordenOpciones: number[] | null;
};

const INTENTOS_MAXIMOS = 10;

/** 16 caracteres al azar de [a-z0-9]. */
export function generarSemilla(): string {
  const alfabeto = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  let s = "";
  for (const b of bytes) s += alfabeto[b % alfabeto.length];
  return s;
}

/** Hash FNV-1a de 32 bits. */
function fnv1a(texto: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Generador pseudoaleatorio determinista. Devuelve números en [0, 1). */
function mulberry32(semilla: number): () => number {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mezcla Fisher–Yates de los índices 0..n-1. */
function permutacion(n: number, texto: string): number[] {
  const azar = mulberry32(fnv1a(texto));
  const p = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(azar() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  return p;
}

const igual = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Orden (índices de ítems) de cada letra hasta la pedida; la B, C y D no repiten ninguna anterior. */
function ordenesHasta(cantidad: number, semilla: string, letra: LetraVersion): number[][] {
  const ordenes: number[][] = [Array.from({ length: cantidad }, (_, i) => i)];
  const hasta = LETRAS_VERSION.indexOf(letra);
  for (let k = 1; k <= hasta; k++) {
    const l = LETRAS_VERSION[k];
    let candidato = permutacion(cantidad, `${semilla}:${l}`);
    for (let intento = 1; intento <= INTENTOS_MAXIMOS; intento++) {
      if (cantidad < 2 || !ordenes.some((o) => igual(o, candidato))) break;
      if (intento === INTENTOS_MAXIMOS) break;
      candidato = permutacion(cantidad, `${semilla}:${l}:${intento}`);
    }
    ordenes.push(candidato);
  }
  return ordenes;
}

export function armarVersion(
  items: ItemParaVersion[],
  semilla: string,
  letra: LetraVersion,
): ItemEnVersion[] {
  const orden = ordenesHasta(items.length, semilla, letra)[LETRAS_VERSION.indexOf(letra)];
  return orden.map((indice) => {
    const item = items[indice];
    if (item.tipo !== "OPCION_MULTIPLE" || !item.opciones) {
      return { id: item.id, ordenOpciones: null };
    }
    const n = item.opciones.length;
    const ordenOpciones =
      letra === "A"
        ? Array.from({ length: n }, (_, i) => i)
        : permutacion(n, `${semilla}:${letra}:op:${item.id}`);
    return { id: item.id, ordenOpciones };
  });
}
