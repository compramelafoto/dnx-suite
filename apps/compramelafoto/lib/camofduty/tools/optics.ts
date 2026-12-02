/**
 * Cuentas ópticas sencillas para las herramientas didácticas:
 * ángulo de visión, ley del inverso del cuadrado, movimiento en la foto y
 * temperatura de color.
 */

import { circleOfConfusionMm, cropFactor, getToolSensor, type ToolSensorId } from "./sensors";

const RAD_TO_DEG = 180 / Math.PI;

/* ───────────── Ángulo de visión ───────────── */

export interface FieldOfView {
  realFocalMm: number;
  horizontalDeg: number;
  verticalDeg: number;
  diagonalDeg: number;
  /** Ancho de la escena que entra en la foto a `distanceM` (m). */
  widthAtDistanceM: number;
  heightAtDistanceM: number;
}

/** Ángulo de visión con la focal real del objetivo sobre el sensor elegido. */
export function fieldOfView(realFocalMm: number, sensorId: ToolSensorId, distanceM: number): FieldOfView {
  const s = getToolSensor(sensorId);
  const f = Math.max(0.5, realFocalMm);
  const angle = (size: number) => 2 * Math.atan(size / (2 * f)) * RAD_TO_DEG;
  return {
    realFocalMm: f,
    horizontalDeg: angle(s.widthMm),
    verticalDeg: angle(s.heightMm),
    diagonalDeg: angle(Math.hypot(s.widthMm, s.heightMm)),
    widthAtDistanceM: (s.widthMm * distanceM) / f,
    heightAtDistanceM: (s.heightMm * distanceM) / f,
  };
}

/** Focal equivalente en full frame (objetivo de 35 mm en APS-C ≈ 53 mm). */
export function equivalentFocal(realFocalMm: number, sensorId: ToolSensorId): number {
  return realFocalMm * cropFactor(getToolSensor(sensorId));
}

export function focalFamily(equivalentMm: number): string {
  if (equivalentMm < 21) return "Gran angular extremo";
  if (equivalentMm < 35) return "Gran angular";
  if (equivalentMm < 45) return "Angular moderado";
  if (equivalentMm <= 60) return "Normal (parecido al ojo)";
  if (equivalentMm <= 135) return "Teleobjetivo corto (retrato)";
  if (equivalentMm <= 300) return "Teleobjetivo";
  return "Superteleobjetivo";
}

/* ───────────── Luz y distancia ───────────── */

/** Pasos de luz que se pierden al alejar la luz de d1 a d2 (positivo = menos luz). */
export function stopsLostByDistance(fromM: number, toM: number): number {
  return 2 * Math.log2(Math.max(0.01, toM) / Math.max(0.01, fromM));
}

/** Intensidad relativa respecto de 1 m (1 = 100 %). */
export function relativeIntensity(distanceM: number, referenceM = 1): number {
  const d = Math.max(0.01, distanceM);
  return (referenceM * referenceM) / (d * d);
}

/* ───────────── Movimiento en la foto ───────────── */

export interface MotionInput {
  /** Velocidad del sujeto en km/h, cruzando el encuadre. */
  subjectKmh: number;
  distanceM: number;
  realFocalMm: number;
  sensorId: ToolSensorId;
  shutterSeconds: number;
  /** Ancho de la foto en píxeles (24 MP 3:2 ≈ 6000). */
  imageWidthPx?: number;
}

export interface MotionResult {
  /** Cuánto se corre el sujeto sobre el sensor (mm). */
  displacementOnSensorMm: number;
  /** Cuánto se corre en la foto (px). */
  blurPx: number;
  /** Fracción del ancho de la foto. */
  blurFraction: number;
  /** Tiempo más largo que congela el movimiento (corrimiento ≤ 1 círculo de confusión). */
  freezeSeconds: number;
}

export function motionBlur(input: MotionInput): MotionResult {
  const s = getToolSensor(input.sensorId);
  const width = input.imageWidthPx ?? 6000;
  const speedMs = input.subjectKmh / 3.6;
  const travelM = speedMs * input.shutterSeconds;
  const magnification = input.realFocalMm / Math.max(0.01, input.distanceM * 1000 - input.realFocalMm);
  const displacementOnSensorMm = travelM * 1000 * magnification;
  const pxPerMm = width / s.widthMm;
  // "Congelado" = el corrimiento no supera el círculo de confusión, el mismo
  // criterio de nitidez que usa la profundidad de campo (copia de 20 × 30 cm
  // vista a distancia normal).
  const freezeMm = circleOfConfusionMm(s);
  const perSecondMm = speedMs * 1000 * magnification;
  return {
    displacementOnSensorMm,
    blurPx: displacementOnSensorMm * pxPerMm,
    blurFraction: displacementOnSensorMm / s.widthMm,
    freezeSeconds: perSecondMm > 0 ? freezeMm / perSecondMm : Number.POSITIVE_INFINITY,
  };
}

/** Regla clásica a pulso: 1 / (focal equivalente), mejorada por el estabilizador. */
export function handheldMinSeconds(equivalentMm: number, stabilizerStops: number): number {
  return (1 / Math.max(1, equivalentMm)) * 2 ** stabilizerStops;
}

/** `sprite`: recorte de photo-assets que lo muestra en la vista previa. */
export const MOVING_SUBJECTS = [
  { id: "caminar", label: "Persona caminando", kmh: 5, sprite: "caminante" },
  { id: "bici", label: "Bicicleta", kmh: 20, sprite: "ciclista" },
  { id: "auto-ciudad", label: "Auto en la ciudad", kmh: 40, sprite: "auto" },
  { id: "auto-ruta", label: "Auto en la ruta", kmh: 110, sprite: "auto" },
] as const;

/* ───────────── Temperatura de color ───────────── */

/**
 * Color aproximado de un cuerpo negro (1000–40000 K) en sRGB 0–255.
 * Ajuste de curvas de Tanner Helland, suficiente para mostrar el tono.
 */
export function kelvinToRgb(kelvin: number): [number, number, number] {
  const t = Math.max(1000, Math.min(40000, kelvin)) / 100;
  const clamp = (v: number) => Math.max(0, Math.min(255, v));
  const r = t <= 66 ? 255 : clamp(329.698727446 * (t - 60) ** -0.1332047592);
  const g = t <= 66 ? clamp(99.4708025861 * Math.log(t) - 161.1195681661) : clamp(288.1221695283 * (t - 60) ** -0.0755148492);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : clamp(138.5177312231 * Math.log(t - 10) - 305.0447927307);
  return [r, g, b];
}

/**
 * Dominante que queda en la foto: la luz de la escena dividida por la luz que
 * la cámara cree que hay (el balance de blancos). Normalizado al canal mayor.
 */
export function colorCast(sceneKelvin: number, whiteBalanceKelvin: number): [number, number, number] {
  const light = kelvinToRgb(sceneKelvin);
  const assumed = kelvinToRgb(whiteBalanceKelvin);
  const ratio = light.map((c, i) => c / Math.max(1, assumed[i]));
  const max = Math.max(...ratio);
  return ratio.map((c) => Math.round((c / max) * 255)) as [number, number, number];
}

export const LIGHT_SOURCES = [
  { id: "vela", label: "Vela", kelvin: 1900 },
  { id: "tungsteno", label: "Lámpara incandescente", kelvin: 2800 },
  { id: "halogena", label: "Halógena / luz de estudio cálida", kelvin: 3200 },
  { id: "amanecer", label: "Hora dorada", kelvin: 3500 },
  { id: "fluorescente", label: "Tubo fluorescente", kelvin: 4200 },
  { id: "sol", label: "Sol de mediodía / flash", kelvin: 5600 },
  { id: "nublado", label: "Día nublado", kelvin: 6500 },
  { id: "sombra", label: "Sombra con cielo azul", kelvin: 7500 },
  { id: "cielo", label: "Cielo azul despejado", kelvin: 10000 },
] as const;

export function describeCast(sceneKelvin: number, whiteBalanceKelvin: number): string {
  const diff = Math.log2(whiteBalanceKelvin / sceneKelvin);
  if (Math.abs(diff) < 0.08) return "Colores neutros: el balance coincide con la luz.";
  if (diff > 0) {
    return diff > 0.5
      ? "Muy cálida: la cámara espera una luz más azul que la real y la foto sale naranja."
      : "Algo cálida: tonos anaranjados suaves.";
  }
  return diff < -0.5
    ? "Muy fría: la cámara espera una luz más cálida que la real y la foto sale azul."
    : "Algo fría: tonos azulados suaves.";
}
