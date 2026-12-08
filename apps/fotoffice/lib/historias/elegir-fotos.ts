import { distanciaHash, type Medida } from "./medir-foto";

export type Candidata = { id: string; medida: Medida };

const BRILLO_MINIMO = 40;
const BRILLO_MAXIMO = 225;
/** Dos fotos con esta distancia de Hamming o menos se consideran casi iguales. */
const DISTANCIA_DUPLICADA = 6;

/** Percentil `p` (0–1) con interpolación lineal. */
function percentil(valores: number[], p: number): number {
  if (valores.length === 0) return 0;
  const orden = [...valores].sort((a, b) => a - b);
  const pos = p * (orden.length - 1);
  const abajo = Math.floor(pos);
  const arriba = Math.ceil(pos);
  return orden[abajo] + (orden[arriba] - orden[abajo]) * (pos - abajo);
}

function esDuplicada(c: Candidata, elegidas: Candidata[]): boolean {
  return elegidas.some((e) => distanciaHash(e.medida.hash, c.medida.hash) <= DISTANCIA_DUPLICADA);
}

/**
 * Suma a `elegidas` hasta `cantidad` fotos del `pool` (en orden de galería),
 * repartidas a lo largo y sin casi duplicadas. Determinista.
 */
function completar(
  pool: Candidata[],
  elegidas: Candidata[],
  previas: Candidata[],
  cantidad: number,
  posicion: Map<string, number>,
) {
  // Paso 1: un tramo por foto pedida; de cada tramo, la más cercana al centro que no sea repetida.
  const faltan = cantidad - elegidas.length;
  if (faltan <= 0 || pool.length === 0) return;
  const tramo = pool.length / faltan;
  for (let t = 0; t < faltan && elegidas.length < cantidad; t++) {
    const desde = Math.floor(t * tramo);
    const hasta = Math.max(desde + 1, Math.floor((t + 1) * tramo));
    const centro = (desde + hasta - 1) / 2;
    const delTramo = pool
      .slice(desde, hasta)
      .map((c, i) => ({ c, d: Math.abs(desde + i - centro) }))
      .sort((a, b) => a.d - b.d);
    const hallada = delTramo.find(({ c }) => !elegidas.includes(c) && !esDuplicada(c, [...previas, ...elegidas]));
    if (hallada) elegidas.push(hallada.c);
  }
  // Paso 2: si quedaron huecos, la que más se aleja (en orden de galería) de las ya elegidas.
  while (elegidas.length < cantidad) {
    let mejor: Candidata | null = null;
    let mejorDist = -1;
    for (const c of pool) {
      if (elegidas.includes(c) || esDuplicada(c, [...previas, ...elegidas])) continue;
      const p = posicion.get(c.id)!;
      const dist = elegidas.length
        ? Math.min(...elegidas.map((e) => Math.abs(posicion.get(e.id)! - p)))
        : 0;
      if (dist > mejorDist) {
        mejor = c;
        mejorDist = dist;
      }
    }
    if (!mejor) return;
    elegidas.push(mejor);
  }
}

/**
 * Elige hasta `cantidad` ids de fotos buenas y distintas, repartidas a lo largo de la galería.
 * Devuelve menos si no alcanzan las buenas: nunca rellena con malas.
 * El umbral de nitidez (percentil 25) se calcula sobre TODAS las candidatas, usadas incluidas.
 */
export function elegirFotos(
  cands: Candidata[],
  usadas: Set<string>,
  cantidad: number,
  opciones?: { preferir?: "VERTICAL" | "MEZCLA" },
): string[] {
  if (cantidad <= 0) return [];
  const umbral = percentil(cands.map((c) => c.medida.nitidez), 0.25);
  const posicion = new Map(cands.map((c, i) => [c.id, i]));

  const elegibles = cands.filter(
    (c) =>
      !usadas.has(c.id) &&
      c.medida.brillo >= BRILLO_MINIMO &&
      c.medida.brillo <= BRILLO_MAXIMO &&
      c.medida.nitidez >= umbral,
  );

  // Las ya usadas también cuentan para detectar casi duplicadas entre historias distintas.
  const previas = cands.filter((c) => usadas.has(c.id));
  const elegidas: Candidata[] = [];
  if (opciones?.preferir === "VERTICAL") {
    completar(
      elegibles.filter((c) => c.medida.alto > c.medida.ancho),
      elegidas,
      previas,
      cantidad,
      posicion,
    );
  }
  completar(elegibles, elegidas, previas, cantidad, posicion);

  return elegidas.sort((a, b) => posicion.get(a.id)! - posicion.get(b.id)!).map((c) => c.id);
}
