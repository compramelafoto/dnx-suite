/**
 * Triángulo de exposición en tercios de paso.
 *
 * Las tres escalas de la cámara (diafragma, tiempo, ISO) son escalas en
 * tercios: moverse un lugar es 1/3 de paso de luz. Así la compensación es
 * aritmética entera y no acumula errores de redondeo.
 */

import { APERTURE_PRESETS, ISO_PRESETS, SHUTTER_PRESETS } from "@/lib/simulator/camera-types";

export type ExposureParam = "aperture" | "shutter" | "iso";

export interface ExposureSettings {
  /** Índice en APERTURE_PRESETS (0 = f/1.4). */
  apertureIndex: number;
  /** Índice en SHUTTER_PRESETS (0 = 1/8000). */
  shutterIndex: number;
  /** Índice en ISO_PRESETS (0 = ISO 100). */
  isoIndex: number;
}

export const SCALE_LENGTH: Record<ExposureParam, number> = {
  aperture: APERTURE_PRESETS.length,
  shutter: SHUTTER_PRESETS.length,
  iso: ISO_PRESETS.length,
};

const KEY: Record<ExposureParam, keyof ExposureSettings> = {
  aperture: "apertureIndex",
  shutter: "shutterIndex",
  iso: "isoIndex",
};

export function apertureLabel(i: number): string {
  return `f/${APERTURE_PRESETS[i]}`;
}
export function shutterLabel(i: number): string {
  const v = SHUTTER_PRESETS[i];
  return v.endsWith('"') ? `${v.slice(0, -1).replace(".", ",")} s` : `${v} s`;
}
export function isoLabel(i: number): string {
  return `ISO ${ISO_PRESETS[i]}`;
}

export function labelOf(param: ExposureParam, index: number): string {
  if (param === "aperture") return apertureLabel(index);
  if (param === "shutter") return shutterLabel(index);
  return isoLabel(index);
}

/** Tiempo de exposición exacto en segundos (1/125 → 1/128). */
export function shutterSeconds(i: number): number {
  return 2 ** (-13 + i / 3);
}

/** EV100 de los ajustes: log2(N²/t) − log2(ISO/100). */
export function settingsEv100(s: ExposureSettings): number {
  const apertureStops = 1 + s.apertureIndex / 3;
  const shutterStops = -13 + s.shutterIndex / 3;
  const isoStops = s.isoIndex / 3;
  return apertureStops - shutterStops - isoStops;
}

/**
 * Diferencia con la luz de la escena en pasos.
 * Positivo = entra más luz de la necesaria (sobreexpuesta).
 */
export function exposureOffsetStops(s: ExposureSettings, sceneEv100: number): number {
  return sceneEv100 - settingsEv100(s);
}

function clampIndex(param: ExposureParam, i: number): number {
  return Math.max(0, Math.min(SCALE_LENGTH[param] - 1, i));
}

/**
 * Luz que aporta mover un ajuste un lugar: abrir el diafragma (índice menor),
 * alargar el tiempo (índice mayor) o subir el ISO (índice mayor) suman luz.
 */
const LIGHT_SIGN: Record<ExposureParam, 1 | -1> = { aperture: -1, shutter: 1, iso: 1 };

export interface ChangeResult {
  settings: ExposureSettings;
  /** Tercios que el ajuste compensador no pudo absorber (llegó al tope). */
  uncompensatedThirds: number;
}

/**
 * Cambia `param` a `newIndex` y mueve `compensateWith` para que la foto quede
 * igual de expuesta. Si el compensador llega al final de su escala, devuelve
 * cuántos tercios quedaron sin compensar.
 */
export function changeKeepingExposure(
  current: ExposureSettings,
  param: ExposureParam,
  newIndex: number,
  compensateWith: ExposureParam | null,
): ChangeResult {
  const next: ExposureSettings = { ...current };
  const target = clampIndex(param, newIndex);
  const deltaLightThirds = (target - current[KEY[param]]) * LIGHT_SIGN[param];
  next[KEY[param]] = target;
  if (!compensateWith || compensateWith === param || deltaLightThirds === 0) {
    return { settings: next, uncompensatedThirds: deltaLightThirds };
  }
  const from = current[KEY[compensateWith]];
  const got = clampIndex(compensateWith, from - deltaLightThirds * LIGHT_SIGN[compensateWith]);
  next[KEY[compensateWith]] = got;
  const providedLightThirds = (got - from) * LIGHT_SIGN[compensateWith];
  return { settings: next, uncompensatedThirds: deltaLightThirds + providedLightThirds };
}

/** Valores de luz de referencia (EV a ISO 100). */
export const SCENE_LIGHTS = [
  { id: "nieve", label: "Nieve o arena al sol", ev: 16 },
  { id: "sol", label: "Sol pleno", ev: 15 },
  { id: "nublado-claro", label: "Nublado claro", ev: 14 },
  { id: "nublado", label: "Nublado", ev: 13 },
  { id: "sombra", label: "Sombra abierta", ev: 12 },
  { id: "atardecer", label: "Atardecer", ev: 11 },
  { id: "interior-luminoso", label: "Interior con ventanales", ev: 9 },
  { id: "interior", label: "Interior de casa", ev: 7 },
  { id: "noche-ciudad", label: "Calle de noche", ev: 5 },
  { id: "luna", label: "Paisaje con luna llena", ev: -2 },
] as const;

export type SceneLightId = (typeof SCENE_LIGHTS)[number]["id"];

/** Qué cuenta cada ajuste sobre la foto. */
export function shutterEffect(i: number): string {
  const t = shutterSeconds(i);
  if (t <= 1 / 1000) return "Congela lo muy rápido: deportes, aves, gotas.";
  if (t <= 1 / 250) return "Congela a una persona caminando o corriendo.";
  if (t <= 1 / 60) return "Sirve a pulso con focales cortas; lo rápido se barre un poco.";
  if (t <= 1 / 8) return "Hace falta apoyo o estabilizador: lo que se mueve se barre.";
  return "Tiempo largo: trípode. El agua se vuelve seda y las luces dejan estelas.";
}

export function apertureEffect(i: number): string {
  const n = APERTURE_PRESETS[i];
  if (n <= 2.8) return "Diafragma muy abierto: poca zona nítida, fondo bien desenfocado.";
  if (n <= 5.6) return "Abierto a medio: el sujeto se separa del fondo.";
  if (n <= 11) return "Medio a cerrado: mucha zona nítida, ideal para grupos y paisajes.";
  return "Muy cerrado: casi todo nítido, pero la difracción empieza a ablandar la imagen.";
}

export function isoEffect(i: number): string {
  const iso = ISO_PRESETS[i];
  if (iso <= 400) return "Imagen limpia, sin ruido visible.";
  if (iso <= 1600) return "Algo de ruido en las sombras; en la mayoría de las cámaras se ve bien.";
  if (iso <= 6400) return "Ruido visible y menos detalle y color.";
  return "Mucho ruido: sólo si no queda otra opción.";
}
