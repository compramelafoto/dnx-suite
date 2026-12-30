/**
 * Configuración de variantes públicas (thumb/preview con marca).
 * Variables de entorno con defaults orientados a uso no reutilizable en redes/sociales.
 */

export type WatermarkDensity = "normal" | "high" | "very_high";

export type PublicPhotoVariantConfig = {
  thumbMaxSide: number;
  thumbQuality: number;
  previewMaxSide: number;
  previewQuality: number;
  watermarkOpacity: number;
  watermarkDensity: WatermarkDensity;
  watermarkCenterBias: boolean;
  /** Sufijo de archivo R2: photo-variants/{id}/thumb_wm_{version}.jpg */
  fileVersion: string;
  /** Versión de caché dinámica legacy en view (bucket horario) */
  dynamicCacheVersion: string;
  fineNoiseStrength: number;
  enableFineNoise: boolean;
};

function parseIntEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function parseFloatEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const n = Number.parseFloat(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function parseDensity(raw: string | undefined): WatermarkDensity {
  const v = (raw ?? "high").trim().toLowerCase();
  if (v === "normal" || v === "high") return v;
  if (v === "very_high") return "very_high";
  return "high";
}

export function isServePregeneratedVariantsEnabled(): boolean {
  const raw = process.env.PHOTO_VARIANTS_SERVE_PREGENERATED?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

export function isGenerateVariantsOnUploadEnabled(): boolean {
  const raw = process.env.PHOTO_VARIANTS_GENERATE_ON_UPLOAD?.trim().toLowerCase();
  if (raw === "0" || raw === "false" || raw === "no") return false;
  return true;
}

export function getPublicPhotoVariantConfig(): PublicPhotoVariantConfig {
  return {
    thumbMaxSide: parseIntEnv("PHOTO_VARIANT_THUMB_MAX_SIDE", 260, 240, 280),
    thumbQuality: parseIntEnv("PHOTO_VARIANT_THUMB_QUALITY", 32, 28, 36),
    previewMaxSide: parseIntEnv("PHOTO_VARIANT_PREVIEW_MAX_SIDE", 640, 540, 720),
    previewQuality: parseIntEnv("PHOTO_VARIANT_PREVIEW_QUALITY", 42, 36, 48),
    watermarkOpacity: parseFloatEnv("PHOTO_WATERMARK_OPACITY", 0.4, 0.2, 0.7),
    watermarkDensity: parseDensity(process.env.PHOTO_WATERMARK_DENSITY),
    watermarkCenterBias: process.env.PHOTO_WATERMARK_CENTER_BIAS?.trim().toLowerCase() !== "false",
    fileVersion: process.env.PHOTO_VARIANT_FILE_VERSION?.trim() || "v7",
    dynamicCacheVersion: process.env.PHOTO_VARIANT_DYNAMIC_CACHE_VERSION?.trim() || "v21-from-original",
    fineNoiseStrength: parseIntEnv("PHOTO_VARIANT_FINE_NOISE_STRENGTH", 5, 2, 12),
    enableFineNoise: process.env.PHOTO_VARIANT_FINE_NOISE?.trim().toLowerCase() !== "false",
  };
}

/**
 * Los álbumes creados desde este momento muestran las fotos más nítidas (las familias veían las
 * vistas pixeladas). Los anteriores quedan como estaban: sus vistas ya guardadas no se rehacen.
 * Se puede mover con PHOTO_VARIANT_HQ_FROM (fecha ISO).
 */
export const HIGH_QUALITY_VARIANTS_FROM_DEFAULT = "2026-12-12T13:00:00-03:00";

/** Marca en el nombre del archivo de las vistas nítidas (p. ej. preview_wm_v7-hq-t1.jpg). */
const HIGH_QUALITY_FILE_SUFFIX = "-hq";

export function highQualityVariantsFrom(): Date {
  const raw = process.env.PHOTO_VARIANT_HQ_FROM?.trim();
  const parsed = raw ? new Date(raw) : null;
  if (parsed && Number.isFinite(parsed.getTime())) return parsed;
  return new Date(HIGH_QUALITY_VARIANTS_FROM_DEFAULT);
}

/**
 * Álbumes viejos que igual muestran las fotos nítidas, elegidos a mano (21/12: Playa y Campamento
 * de Fotoshow). Se suman otros con PHOTO_VARIANT_HQ_ALBUM_IDS (ids separados por coma).
 */
export const HIGH_QUALITY_ALBUM_IDS_DEFAULT: readonly number[] = [1806, 1710];

export function highQualityAlbumIds(): Set<number> {
  const ids = new Set<number>(HIGH_QUALITY_ALBUM_IDS_DEFAULT);
  for (const part of (process.env.PHOTO_VARIANT_HQ_ALBUM_IDS ?? "").split(",")) {
    const n = Number.parseInt(part.trim(), 10);
    if (Number.isInteger(n) && n > 0) ids.add(n);
  }
  return ids;
}

/**
 * ¿El álbum muestra las fotos nítidas? Sí si es de los nuevos o si está en la lista elegida a mano.
 * Sin fecha y fuera de la lista, queda como estaba.
 */
export function albumUsesHighQualityVariants(
  albumCreatedAt: Date | string | null | undefined,
  albumId?: number | null
): boolean {
  if (albumId != null && highQualityAlbumIds().has(albumId)) return true;
  if (!albumCreatedAt) return false;
  const created = new Date(albumCreatedAt);
  if (!Number.isFinite(created.getTime())) return false;
  return created.getTime() >= highQualityVariantsFrom().getTime();
}

/**
 * Config de las vistas según el álbum: los nuevos van a 1200 px y calidad 72 (miniatura 400 px,
 * calidad 60); los viejos siguen con la config de siempre. Marca de agua y protección, iguales.
 */
export function getPublicPhotoVariantConfigForAlbum(
  albumCreatedAt: Date | string | null | undefined,
  albumId?: number | null
): PublicPhotoVariantConfig {
  const base = getPublicPhotoVariantConfig();
  if (!albumUsesHighQualityVariants(albumCreatedAt, albumId)) return base;
  return {
    ...base,
    thumbMaxSide: parseIntEnv("PHOTO_VARIANT_HQ_THUMB_MAX_SIDE", 400, 300, 600),
    thumbQuality: parseIntEnv("PHOTO_VARIANT_HQ_THUMB_QUALITY", 60, 45, 80),
    previewMaxSide: parseIntEnv("PHOTO_VARIANT_HQ_PREVIEW_MAX_SIDE", 1200, 900, 1600),
    previewQuality: parseIntEnv("PHOTO_VARIANT_HQ_PREVIEW_QUALITY", 72, 55, 85),
    fileVersion: `${base.fileVersion}${HIGH_QUALITY_FILE_SUFFIX}`,
  };
}

/** ¿La vista guardada es de las nítidas? */
export function isHighQualityVariantKey(key: string): boolean {
  return key.includes(`${HIGH_QUALITY_FILE_SUFFIX}-`);
}

/**
 * Cómo se dibuja la marca hoy: «t2», con el nombre del centro más suave y sin «PH».
 * «t1» fue la primera con el texto en trazos. Las vistas guardadas antes tenían las
 * letras como cuadraditos (el servidor no tiene tipografías); no se sirven más y se vuelven a
 * dibujar al pedirlas. Va en el código para no depender de la variable de entorno.
 */
export const VARIANT_WATERMARK_DRAWING = "t2";

/** Dibujos anteriores que se siguen sirviendo: se ven bien y rehacerlos en todos los álbumes sale caro. */
const ACCEPTED_PREVIOUS_DRAWINGS: readonly string[] = ["t1"];

/** Álbumes donde las vistas ya guardadas se redibujan con la marca de hoy (27/12: Playa de Fotoshow). */
export const REDRAW_WATERMARK_ALBUM_IDS: readonly number[] = [1806];

export function thumbVariantR2Key(photoId: number, fileVersion: string): string {
  return `photo-variants/${photoId}/thumb_wm_${fileVersion}-${VARIANT_WATERMARK_DRAWING}.jpg`;
}

export function previewVariantR2Key(photoId: number, fileVersion: string): string {
  return `photo-variants/${photoId}/preview_wm_${fileVersion}-${VARIANT_WATERMARK_DRAWING}.jpg`;
}

/** ¿Se puede servir la vista guardada? Si no, se dibuja de nuevo al pedirla. */
export function isCurrentWatermarkVariantKey(key: string, albumId?: number | null): boolean {
  if (key.endsWith(`-${VARIANT_WATERMARK_DRAWING}.jpg`)) return true;
  if (albumId != null && REDRAW_WATERMARK_ALBUM_IDS.includes(albumId)) return false;
  return ACCEPTED_PREVIOUS_DRAWINGS.some((drawing) => key.endsWith(`-${drawing}.jpg`));
}
