import type { Cuenta } from "../plan";
import { LOGO_DNX_PNG_BASE64 } from "./logos";

/**
 * Recursos fijos de las plantillas de historias: el logo (la firma «Dnx», la misma para las dos
 * cuentas), en blanco (para fondos oscuros) y en negro (para fondos blancos o crema). Cada cuenta
 * conserva su referencia por si algún día vuelven a tener marcas distintas.
 *
 * Las plantillas son sobrias (fondos lisos, sin degradados ni formas de color), así que ya no
 * hay «pinturas» generadas: sólo los logos.
 *
 * El logo negro no se guarda aparte: el PNG de logos.ts es de paleta (todos los colores son
 * blanco y la forma está en la transparencia), así que alcanza con reescribir la paleta.
 */

export const LOGO_REF: Record<Cuenta, string> = {
  ESTUDIO: "dnx:logo-estudio",
  FOTOGRAFIA: "dnx:logo-fotografia",
};

export const LOGO_REF_OSCURO: Record<Cuenta, string> = {
  ESTUDIO: "dnx:logo-estudio:negro",
  FOTOGRAFIA: "dnx:logo-fotografia:negro",
};

/** Color del logo negro: casi negro, como el texto de las plantillas claras. */
const TINTA_OSCURA = [0x1a, 0x1a, 0x1a] as const;

const TABLA_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Buffer): number {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLA_CRC[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** El mismo PNG de paleta con todos los colores de la paleta cambiados por `rgb`. */
function teñirPaleta(png: Buffer, rgb: readonly [number, number, number]): Buffer {
  const salida = Buffer.from(png);
  let i = 8; // firma
  while (i + 8 <= salida.length) {
    const largo = salida.readUInt32BE(i);
    const tipo = salida.toString("ascii", i + 4, i + 8);
    if (tipo === "PLTE") {
      for (let k = 0; k + 2 < largo; k += 3) {
        salida[i + 8 + k] = rgb[0];
        salida[i + 8 + k + 1] = rgb[1];
        salida[i + 8 + k + 2] = rgb[2];
      }
      salida.writeUInt32BE(crc32(salida.subarray(i + 4, i + 8 + largo)), i + 8 + largo);
      return salida;
    }
    i += 12 + largo;
  }
  throw new Error("El logo no es un PNG de paleta");
}

const BASE64: Record<string, string> = {
  [LOGO_REF.ESTUDIO]: LOGO_DNX_PNG_BASE64,
  [LOGO_REF.FOTOGRAFIA]: LOGO_DNX_PNG_BASE64,
  [LOGO_REF_OSCURO.ESTUDIO]: LOGO_DNX_PNG_BASE64,
  [LOGO_REF_OSCURO.FOTOGRAFIA]: LOGO_DNX_PNG_BASE64,
};
const OSCUROS = new Set(Object.values(LOGO_REF_OSCURO));
const cache = new Map<string, Uint8Array>();

/**
 * Bytes de un recurso fijo de las plantillas (un logo). `null` si la referencia no es de las
 * historias: quien arma la pieza resuelve ahí sus fotos.
 */
export function leerRecursoHistoria(ref: string): Uint8Array | null {
  const enCache = cache.get(ref);
  if (enCache) return enCache;
  const base64 = BASE64[ref];
  if (!base64) return null;
  const png = Buffer.from(base64, "base64");
  const bytes = new Uint8Array(OSCUROS.has(ref) ? teñirPaleta(png, TINTA_OSCURA) : png);
  cache.set(ref, bytes);
  return bytes;
}
