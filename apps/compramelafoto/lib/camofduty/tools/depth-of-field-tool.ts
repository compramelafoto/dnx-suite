/**
 * Calculadora de profundidad de campo (vista de costado).
 *
 * La focal se elige como "equivalente full frame" para que el encuadre sea el
 * mismo en todos los sensores; la cuenta óptica usa la focal real.
 */

import { calculateDepthOfFieldLimits } from "@/lib/simulator/depth-of-field";
import { circleOfConfusionMm, cropFactor, getToolSensor, type ToolSensorId } from "./sensors";

export interface DepthOfFieldInput {
  sensorId: ToolSensorId;
  /** Focal equivalente en full frame (mm). */
  equivalentFocalMm: number;
  /** Número f real del objetivo. */
  aperture: number;
  /** Distancia de enfoque (m). */
  focusDistanceM: number;
  /** Distancia al fondo (m). */
  backgroundDistanceM: number;
}

export interface DepthOfFieldResult {
  realFocalMm: number;
  cropFactor: number;
  circleOfConfusionMm: number;
  nearLimitM: number;
  farLimitM: number;
  /** Infinity si llega hasta el infinito. */
  totalDepthM: number;
  /** Zona nítida delante del punto de enfoque. */
  frontDepthM: number;
  /** Zona nítida detrás del punto de enfoque (Infinity si llega al infinito). */
  rearDepthM: number;
  hyperfocalM: number;
  /** Diafragma que daría la misma profundidad en full frame. */
  equivalentAperture: number;
  /** Alto de la escena que entra en el encuadre a la distancia de enfoque (m). */
  frameHeightAtFocusM: number;
  /** Disco de desenfoque del fondo como fracción del alto de la foto. */
  backgroundBlurFraction: number;
  /** El fondo está dentro de la zona nítida. */
  backgroundSharp: boolean;
}

/** b = f² · |d − s| / (N · d · (s − f)), todo en mm. */
export function blurDiscMm(focalMm: number, aperture: number, focusM: number, subjectM: number): number {
  const f = focalMm;
  const s = Math.max(focusM * 1000, f * 1.01);
  const d = subjectM * 1000;
  if (!Number.isFinite(d)) return (f * f) / (aperture * (s - f));
  return (f * f * Math.abs(d - s)) / (aperture * d * (s - f));
}

export function computeDepthOfField(input: DepthOfFieldInput): DepthOfFieldResult {
  const sensor = getToolSensor(input.sensorId);
  const crop = cropFactor(sensor);
  const coc = circleOfConfusionMm(sensor);
  const realFocalMm = input.equivalentFocalMm / crop;
  const limits = calculateDepthOfFieldLimits({
    focusDistanceM: input.focusDistanceM,
    focalLengthMm: realFocalMm,
    aperture: input.aperture,
    circleOfConfusionMm: coc,
  });
  const near = Math.min(limits.nearLimitM, input.focusDistanceM);
  const far = limits.farLimitM;
  const disc = blurDiscMm(realFocalMm, input.aperture, input.focusDistanceM, input.backgroundDistanceM);
  return {
    realFocalMm,
    cropFactor: crop,
    circleOfConfusionMm: coc,
    nearLimitM: near,
    farLimitM: far,
    totalDepthM: Number.isFinite(far) ? far - near : Number.POSITIVE_INFINITY,
    frontDepthM: input.focusDistanceM - near,
    rearDepthM: Number.isFinite(far) ? far - input.focusDistanceM : Number.POSITIVE_INFINITY,
    hyperfocalM: limits.hyperfocalM,
    equivalentAperture: input.aperture * crop,
    frameHeightAtFocusM: (sensor.heightMm * input.focusDistanceM) / realFocalMm,
    backgroundBlurFraction: disc / sensor.heightMm,
    backgroundSharp: input.backgroundDistanceM <= far && input.backgroundDistanceM >= near,
  };
}

/** "1,25 m", "38 cm", "∞". */
export function formatDistance(m: number): string {
  if (!Number.isFinite(m)) return "∞";
  if (m < 1) return `${Math.round(m * 100)} cm`;
  if (m < 10) return `${m.toFixed(2).replace(".", ",")} m`;
  if (m < 100) return `${m.toFixed(1).replace(".", ",")} m`;
  return `${Math.round(m)} m`;
}
