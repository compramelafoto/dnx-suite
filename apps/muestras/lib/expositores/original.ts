import { can, type ActivityRole } from "@repo/muestras";

/**
 * El archivo original en alta de una obra de expositor, para imprimir (lógica pura: sin base ni
 * bucket, se usa también en el navegador). No hay columna en la base: el archivo vive en el bucket
 * privado con una clave que sale de la obra, y su nombre, tamaño y tipo van en la metadata.
 *
 * - Final: `originales-expositores/<activityId>/<exhibitorWorkId>`.
 * - Subida en curso: `originales-expositores/<activityId>/<exhibitorWorkId>.subida-<12 letras>`. El
 *   navegador sube ahí; al confirmar se revisa la firma del archivo y recién entonces se copia a la
 *   clave final. Un archivo roto nunca pisa un original bueno.
 */

export const ORIGINAL_EXPOSITOR_MAX_BYTES = 100 * 1024 * 1024;

export const TIPOS_ORIGINAL_EXPOSITOR = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/tiff": "tif",
} as const;
export type TipoOriginal = keyof typeof TIPOS_ORIGINAL_EXPOSITOR;

export const esTipoOriginal = (mime: unknown): mime is TipoOriginal => typeof mime === "string" && Object.hasOwn(TIPOS_ORIGINAL_EXPOSITOR, mime);

const ES_ID = /^[A-Za-z0-9_-]{1,64}$/;
const PREFIJO = "originales-expositores";

/** La clave final del original de una obra. Lanza si algún id no tiene forma. */
export function claveDeOriginalExpositor(activityId: string, exhibitorWorkId: string): string {
  if (!ES_ID.test(activityId) || !ES_ID.test(exhibitorWorkId)) throw new Error("Id inválido.");
  return `${PREFIJO}/${activityId}/${exhibitorWorkId}`;
}

/** La clave temporal de una subida (`sufijo`: 12 letras o números en minúscula). */
export function claveDeSubidaExpositor(activityId: string, exhibitorWorkId: string, sufijo: string): string {
  if (!/^[a-z0-9]{12}$/.test(sufijo)) throw new Error("Sufijo inválido.");
  return `${claveDeOriginalExpositor(activityId, exhibitorWorkId)}.subida-${sufijo}`;
}

/** ¿Es la clave de una subida de esta obra (y no de otra)? */
export function esClaveDeSubidaExpositor(clave: unknown, activityId: string, exhibitorWorkId: string): clave is string {
  if (typeof clave !== "string") return false;
  let base: string;
  try {
    base = claveDeOriginalExpositor(activityId, exhibitorWorkId);
  } catch {
    return false;
  }
  return clave.startsWith(`${base}.subida-`) && /^[a-z0-9]{12}$/.test(clave.slice(base.length + ".subida-".length));
}

const MB = 1024 * 1024;

/** Lo que se declara al pedir la subida: tipo y tamaño. `null` si está bien; si no, el motivo. */
export function problemaDeArchivoOriginal(archivo: { mime: unknown; bytes: unknown }): string | null {
  if (!esTipoOriginal(archivo.mime)) return "El original tiene que ser JPG, TIFF o PNG.";
  const bytes = archivo.bytes;
  if (typeof bytes !== "number" || !Number.isInteger(bytes) || bytes <= 0) return "El archivo está vacío.";
  if (bytes > ORIGINAL_EXPOSITOR_MAX_BYTES) return `El original puede pesar hasta ${ORIGINAL_EXPOSITOR_MAX_BYTES / MB} MB.`;
  return null;
}

/**
 * El tipo por la extensión, para cuando el navegador no lo informa (pasa con algunos TIFF).
 * `null` si la extensión no es de un formato aceptado.
 */
export function tipoPorNombre(nombre: string): TipoOriginal | null {
  const ext = nombre.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "png") return "image/png";
  if (ext === "tif" || ext === "tiff") return "image/tiff";
  return null;
}

/** El formato real por los primeros bytes (firma del archivo), o `null` si no es JPEG, PNG ni TIFF. */
export function tipoPorFirma(b: Uint8Array): TipoOriginal | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x)) return "image/png";
  // TIFF clásico (42) y BigTIFF (43), en orden Intel (II) o Motorola (MM).
  if (b.length >= 4 && b[0] === 0x49 && b[1] === 0x49 && (b[2] === 0x2a || b[2] === 0x2b) && b[3] === 0x00) return "image/tiff";
  if (b.length >= 4 && b[0] === 0x4d && b[1] === 0x4d && b[2] === 0x00 && (b[3] === 0x2a || b[3] === 0x2b)) return "image/tiff";
  return null;
}

/** Sin caracteres que rompen un nombre de archivo, sin espacios de más y con largo razonable. */
function limpiarNombre(s: string): string {
  return s
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 150)
    .trim();
}

/** El nombre original tal como se guarda en la metadata (limpio; `null` si no queda nada). */
export function nombreOriginalLimpio(nombre: unknown): string | null {
  if (typeof nombre !== "string") return null;
  const limpio = limpiarNombre(nombre);
  return limpio || null;
}

/** La metadata del objeto sólo admite ASCII: el nombre va codificado. */
export const codificarNombre = (nombre: string) => encodeURIComponent(nombre);
export function decodificarNombre(valor: string | undefined | null): string | null {
  if (!valor) return null;
  try {
    return nombreOriginalLimpio(decodeURIComponent(valor));
  } catch {
    return null;
  }
}

/**
 * El nombre con que se descarga: el original que subió quien expone (con la extensión del formato
 * real si le faltaba) o, si no está, `<Autor> - <Título>.<ext>`.
 */
export function nombreDeDescarga({ nombreOriginal, autor, titulo, mime }: { nombreOriginal: string | null; autor: string; titulo: string; mime: string | null }): string {
  const ext = esTipoOriginal(mime) ? TIPOS_ORIGINAL_EXPOSITOR[mime] : "jpg";
  const original = nombreOriginal ? limpiarNombre(nombreOriginal) : "";
  if (original) return tipoPorNombre(original) ? original : `${original}.${ext}`;
  const base = limpiarNombre([autor, titulo].map((s) => s.trim()).filter(Boolean).join(" - ")) || "obra";
  return `${base}.${ext}`;
}

/**
 * `Content-Disposition` de descarga: un nombre ASCII para navegadores viejos y el nombre completo en
 * UTF-8 (RFC 6266 / 5987).
 */
export function contentDispositionDeDescarga(nombre: string): string {
  const ascii = nombre.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9 ._()-]+/g, "-").replace(/-{2,}/g, "-") || "obra";
  const utf8 = encodeURIComponent(nombre).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

/**
 * ¿Quien expone puede subir o cambiar el original en este estado de la obra? Mientras la obra siga
 * en juego (borrador, enviada, con cambios pedidos o ya en la muestra): el original no cambia lo que
 * se revisa, y quien organiza suele pedirlo después de aprobar. Una obra sacada, no.
 */
export const puedeSubirOriginalEnEstado = (status: string) =>
  status === "DRAFT" || status === "SUBMITTED" || status === "CHANGES_REQUESTED" || status === "APPROVED";

/** Quien organiza (permiso `exhibitors`) o super admin descarga los originales. */
export const puedeDescargarOriginales = (quien: { esSuperAdmin: boolean; role: ActivityRole | null }) =>
  can("exhibitors", { role: quien.role, isSuperAdmin: quien.esSuperAdmin });

/** "24,3 MB" (o "850 KB" si es chico). */
export function tamanoLegible(bytes: number): string {
  if (bytes < MB) return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("es-AR")} KB`;
  return `${(bytes / MB).toLocaleString("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;
}

/** Lo que la pantalla necesita saber de un original guardado. */
export type OriginalGuardado = { nombre: string | null; bytes: number; mime: string | null };
