import type { Gesto } from "./decision";

/**
 * Reconocimiento de gestos en el navegador, a partir de lo que devuelve MediaPipe Face Landmarker.
 * Funciones puras para poder probarlas sin cámara.
 */

export type Punto = { x: number; y: number };

/** Dónde está la nariz entre los dos costados de la cara: 0,5 = de frente. */
export function posicionNariz(puntos: Punto[]): number | null {
  const nariz = puntos[1];
  const izq = puntos[234];
  const der = puntos[454];
  if (!nariz || !izq || !der) return null;
  const ancho = der.x - izq.x;
  if (Math.abs(ancho) < 1e-6) return null;
  return (nariz.x - izq.x) / ancho;
}

export const GIRO = 0.17;

export type Lectura = { caras: number; nariz: number | null; parpadeo: number };

/** -1 o 1 según el lado al que mira (en la imagen de la cámara), 0 si está de frente o no se sabe. */
export function ladoDelGiro(l: Lectura): -1 | 0 | 1 {
  if (l.caras !== 1 || l.nariz === null) return 0;
  if (l.nariz < 0.5 - GIRO) return -1;
  if (l.nariz > 0.5 + GIRO) return 1;
  return 0;
}

export function deFrente(l: Lectura): boolean {
  return l.caras === 1 && l.nariz !== null && Math.abs(l.nariz - 0.5) < 0.08 && l.parpadeo < 0.3;
}

/**
 * ¿La lectura cumple el gesto? El primer giro vale para cualquier lado (así no importa si la
 * cámara invierte la imagen); el segundo tiene que ser hacia el lado contrario.
 */
export function cumple(gesto: Gesto, l: Lectura, ladoAnterior: -1 | 1 | null): boolean {
  if (l.caras !== 1) return false;
  if (gesto === "parpadeo") return l.parpadeo > 0.55 && l.nariz !== null && Math.abs(l.nariz - 0.5) < 0.15;
  const lado = ladoDelGiro(l);
  if (lado === 0) return false;
  return ladoAnterior === null || lado === -ladoAnterior;
}

/** Orden al azar de los tres gestos (Fisher–Yates). */
export function ordenAlAzar(azar: () => number = Math.random): Gesto[] {
  const g: Gesto[] = ["izquierda", "derecha", "parpadeo"];
  for (let i = g.length - 1; i > 0; i--) {
    const j = Math.floor(azar() * (i + 1));
    [g[i], g[j]] = [g[j], g[i]];
  }
  return g;
}

export const INSTRUCCION: Record<Gesto | "frente", string> = {
  frente: "Mirá de frente a la cámara",
  izquierda: "Girá la cabeza hacia la izquierda",
  derecha: "Girá la cabeza hacia la derecha",
  parpadeo: "Cerrá los ojos un momento",
};
