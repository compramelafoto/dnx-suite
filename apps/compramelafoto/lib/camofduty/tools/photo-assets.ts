/**
 * Imágenes realistas de las herramientas (public/camofduty/herramientas).
 *
 * Fondos: fotos reales de Poly Haven (CC0). Recortes: modelos 3D de Cam Of
 * Duty (Rocketbox, MIT; autos y bicis de la calle) renderizados con fondo
 * transparente. Créditos en public/camofduty/herramientas/CREDITOS.md.
 */

const DIR = "/camofduty/herramientas";

export interface BackgroundPhoto {
  src: string;
  width: number;
  height: number;
  /** Altura del horizonte en la foto (fracción desde arriba). */
  horizon: number;
  /** Ángulo de visión horizontal aproximado con el que se tomó (grados). */
  hfovDeg: number;
}

export const BACKGROUNDS = {
  parque: { src: `${DIR}/fondo-parque.webp`, width: 1600, height: 1067, horizon: 0.6, hfovDeg: 62 },
  avenida: { src: `${DIR}/fondo-avenida.webp`, width: 1800, height: 1200, horizon: 0.6, hfovDeg: 62 },
  noche: { src: `${DIR}/fondo-noche.webp`, width: 1800, height: 1200, horizon: 0.51, hfovDeg: 70 },
  living: { src: `${DIR}/fondo-living.webp`, width: 1800, height: 1200, horizon: 0.25, hfovDeg: 70 },
  paisaje: { src: `${DIR}/fondo-paisaje.webp`, width: 1800, height: 1200, horizon: 0.72, hfovDeg: 62 },
} satisfies Record<string, BackgroundPhoto>;

export interface CutoutSprite {
  src: string;
  width: number;
  height: number;
  /** Alto real de lo que se ve (m). */
  heightM: number;
}

export const SPRITES = {
  hombre: { src: `${DIR}/hombre.webp`, width: 367, height: 1100, heightM: 1.78 },
  mujer: { src: `${DIR}/mujer.webp`, width: 295, height: 1100, heightM: 1.68 },
  caminante: { src: `${DIR}/caminante.webp`, width: 524, height: 1100, heightM: 1.78 },
  ciclista: { src: `${DIR}/ciclista.webp`, width: 1075, height: 1100, heightM: 1.75 },
  auto: { src: `${DIR}/auto.webp`, width: 1759, height: 601, heightM: 1.43 },
  planta: { src: `${DIR}/planta.webp`, width: 877, height: 1046, heightM: 0.8 },
} satisfies Record<string, CutoutSprite>;

export type SpriteId = keyof typeof SPRITES;

/** Ancho real (m) del recorte según su alto real. */
export function spriteWidthM(s: CutoutSprite): number {
  return (s.heightM * s.width) / s.height;
}

/**
 * Escala para mostrar una foto de fondo con otra focal desde el mismo lugar:
 * un objetivo más largo recorta la foto (> 1). Nunca menos que 1: la foto no
 * alcanza para ángulos más abiertos que el de la toma.
 */
export function backgroundZoom(photo: BackgroundPhoto, toolHfovDeg: number): number {
  const rad = (d: number) => (d * Math.PI) / 360;
  return Math.max(1, Math.tan(rad(photo.hfovDeg)) / Math.tan(rad(toolHfovDeg)));
}
