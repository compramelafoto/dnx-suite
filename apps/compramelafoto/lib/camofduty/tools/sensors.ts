/**
 * Formatos de sensor para las herramientas didácticas de Cam Of Duty.
 *
 * El círculo de confusión sale de la diagonal ÷ 1442 (el mismo criterio que da
 * 0,03 mm en full frame), así las cuentas son comparables entre formatos.
 */

export type ToolSensorId = "CELULAR" | "UNA_PULGADA" | "MFT" | "APS_C" | "FULL_FRAME" | "MEDIO_FORMATO";

export interface ToolSensor {
  id: ToolSensorId;
  label: string;
  /** Texto corto que explica qué cámaras lo usan. */
  hint: string;
  widthMm: number;
  heightMm: number;
}

export const TOOL_SENSORS: readonly ToolSensor[] = [
  { id: "CELULAR", label: "Celular", hint: "Cámara principal de un celular", widthMm: 9.8, heightMm: 7.3 },
  { id: "UNA_PULGADA", label: "1 pulgada", hint: "Compactas avanzadas y drones", widthMm: 13.2, heightMm: 8.8 },
  { id: "MFT", label: "Micro 4/3", hint: "Olympus/OM System y Panasonic", widthMm: 17.3, heightMm: 13 },
  { id: "APS_C", label: "APS-C", hint: "La mayoría de las réflex y sin espejo de entrada", widthMm: 23.5, heightMm: 15.6 },
  { id: "FULL_FRAME", label: "Full frame", hint: "Formato completo, como el negativo de 35 mm", widthMm: 36, heightMm: 24 },
  { id: "MEDIO_FORMATO", label: "Medio formato", hint: "Fujifilm GFX, Hasselblad X", widthMm: 43.8, heightMm: 32.9 },
] as const;

const FULL_FRAME_DIAGONAL_MM = Math.hypot(36, 24);

export function getToolSensor(id: ToolSensorId): ToolSensor {
  return TOOL_SENSORS.find((s) => s.id === id) ?? TOOL_SENSORS[4];
}

export function sensorDiagonalMm(sensor: ToolSensor): number {
  return Math.hypot(sensor.widthMm, sensor.heightMm);
}

/** Factor de recorte respecto de full frame (APS-C ≈ 1,53). */
export function cropFactor(sensor: ToolSensor): number {
  return FULL_FRAME_DIAGONAL_MM / sensorDiagonalMm(sensor);
}

/** Círculo de confusión aceptable en mm. */
export function circleOfConfusionMm(sensor: ToolSensor): number {
  return sensorDiagonalMm(sensor) / 1442;
}
