/**
 * ¿Las fotos de una galería son de noche? Decide el estilo de las sesiones: una sesión de noche
 * (por ejemplo la previa de unos XV) va con plantillas de neón; una de día, sobrias.
 *
 * Regla, por orden:
 * 1. La hora de la cámara (`DateTimeOriginal` del EXIF, el texto tal cual: «2025:03:08 21:40:02»,
 *    sin convertir zona horaria). Una foto es de noche si se sacó desde las 19:00 o antes de las
 *    07:00. La galería es de noche si lo son más de la mitad de las fotos que tienen hora.
 * 2. Si ninguna foto tiene hora: el brillo (promedio de gris de 0 a 255, el `brillo` de
 *    `medirFoto`). La galería es de noche si la mediana queda por debajo de
 *    `UMBRAL_BRILLO_NOCHE`.
 * 3. Sin datos: de día (sobria, que es lo que va con todo).
 */

/** Hora desde la que una foto se considera de noche (inclusive). */
export const HORA_NOCHE_DESDE = 19;
/** Hora hasta la que una foto se considera de noche (exclusive). */
export const HORA_NOCHE_HASTA = 7;
/**
 * Mediana de brillo por debajo de la cual una galería sin hora se considera de noche. Medido
 * con fotos reales de DNX: las fiestas de noche dan 30–100 y las sesiones de tarde 100–180.
 */
export const UMBRAL_BRILLO_NOCHE = 90;

export type TomaParaNoche = {
  /** Texto EXIF `DateTimeOriginal`, como viene de la cámara. */
  exifFecha?: string | null;
  /** Promedio de gris de 0 a 255. */
  brillo?: number | null;
};

/** Hora (0–23) del texto EXIF «AAAA:MM:DD HH:MM:SS» (o con «-» y «T»); null si no la tiene. */
export function horaDeExif(texto: string | null | undefined): number | null {
  const m = /^\d{4}[:-]\d{2}[:-]\d{2}[ T](\d{2}):\d{2}/.exec(texto ?? "");
  if (!m) return null;
  const hora = Number(m[1]);
  return hora >= 0 && hora <= 23 ? hora : null;
}

export function esNocturna(fotos: TomaParaNoche[]): boolean {
  const horas = fotos.map((f) => horaDeExif(f.exifFecha)).filter((h): h is number => h !== null);
  if (horas.length > 0) {
    const deNoche = horas.filter((h) => h >= HORA_NOCHE_DESDE || h < HORA_NOCHE_HASTA).length;
    return deNoche * 2 > horas.length;
  }
  const brillos = fotos
    .map((f) => f.brillo)
    .filter((b): b is number => typeof b === "number" && Number.isFinite(b))
    .sort((a, b) => a - b);
  if (brillos.length === 0) return false;
  const medio = Math.floor(brillos.length / 2);
  const mediana = brillos.length % 2 ? brillos[medio]! : (brillos[medio - 1]! + brillos[medio]!) / 2;
  return mediana < UMBRAL_BRILLO_NOCHE;
}
