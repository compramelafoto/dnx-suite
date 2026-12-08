import { deflateSync } from "node:zlib";
import type { Cuenta } from "../plan";
import { LOGO_ESTUDIO_PNG_BASE64, LOGO_FOTOGRAFIA_PNG_BASE64 } from "./logos";

/**
 * Recursos fijos de las plantillas de historias: los logos de cada cuenta y las «pinturas»
 * (degradados, brillos y colores lisos).
 *
 * El renderizador del Designer no sabe pintar degradados: sólo rectángulos lisos, líneas,
 * texto e imágenes. Un degradado se dibuja entonces como una imagen PNG que se genera acá, en
 * memoria, a partir de su referencia. La referencia lleva todo lo necesario (medidas y
 * colores), así que no hay archivos que guardar ni subir:
 *
 * - `dnx:lineal:<ancho>x<alto>:<color>:<color>[:<color>]`: degradado de arriba hacia abajo.
 * - `dnx:brillo:<ancho>x<alto>:<color>`: un halo redondo que se desvanece hacia los bordes.
 * - `dnx:liso:<color>`: un color parejo (sirve para círculos y óvalos con `mask`).
 *
 * Los colores van en hexadecimal sin «#», con opacidad opcional (`RRGGBB` o `RRGGBBAA`).
 *
 * Las medidas son las de la caja donde se dibuja: el renderizador encaja la imagen sin
 * deformarla, así que la imagen tiene que tener la misma proporción que la caja. Se genera a
 * un cuarto de resolución (el halo a la mitad): a esa escala no se notan los escalones.
 */

export const LOGO_REF: Record<Cuenta, string> = {
  ESTUDIO: "dnx:logo-estudio",
  FOTOGRAFIA: "dnx:logo-fotografia",
};

const LOGOS: Record<string, string> = {
  [LOGO_REF.ESTUDIO]: LOGO_ESTUDIO_PNG_BASE64,
  [LOGO_REF.FOTOGRAFIA]: LOGO_FOTOGRAFIA_PNG_BASE64,
};

type Rgba = [number, number, number, number];

const RE_COLOR = /^[0-9a-f]{6}([0-9a-f]{2})?$/i;
const RE_MEDIDA = /^(\d{1,4})x(\d{1,4})$/;

function color(hex: string): Rgba | null {
  if (!RE_COLOR.test(hex)) return null;
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16);
  return [n(0), n(2), n(4), hex.length === 8 ? n(6) : 255];
}

function medida(texto: string): { w: number; h: number } | null {
  const m = RE_MEDIDA.exec(texto);
  if (!m) return null;
  const w = Number(m[1]);
  const h = Number(m[2]);
  return w > 0 && h > 0 ? { w, h } : null;
}

// ---------------------------------------------------------------------------
// PNG mínimo (RGBA de 8 bits), para no depender de sharp en el armado de la pieza
// ---------------------------------------------------------------------------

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

function bloquePng(tipo: string, datos: Buffer): Buffer {
  const largo = Buffer.alloc(4);
  largo.writeUInt32BE(datos.length);
  const cuerpo = Buffer.concat([Buffer.from(tipo, "ascii"), datos]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(cuerpo));
  return Buffer.concat([largo, cuerpo, crc]);
}

function png(w: number, h: number, pixel: (x: number, y: number) => Rgba): Uint8Array {
  const fila = w * 4 + 1;
  const crudo = Buffer.alloc(fila * h);
  for (let y = 0; y < h; y++) {
    crudo[y * fila] = 0; // sin filtro
    for (let x = 0; x < w; x++) {
      const p = pixel(x, y);
      const i = y * fila + 1 + x * 4;
      crudo[i] = p[0];
      crudo[i + 1] = p[1];
      crudo[i + 2] = p[2];
      crudo[i + 3] = p[3];
    }
  }
  const cabecera = Buffer.alloc(13);
  cabecera.writeUInt32BE(w, 0);
  cabecera.writeUInt32BE(h, 4);
  cabecera[8] = 8; // bits por canal
  cabecera[9] = 6; // RGBA
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      bloquePng("IHDR", cabecera),
      bloquePng("IDAT", deflateSync(crudo)),
      bloquePng("IEND", Buffer.alloc(0)),
    ]),
  );
}

const mezclar = (a: Rgba, b: Rgba, t: number): Rgba =>
  [0, 1, 2, 3].map((i) => Math.round(a[i]! + (b[i]! - a[i]!) * t)) as Rgba;

function lineal(w: number, h: number, colores: Rgba[]): Uint8Array {
  const pw = Math.max(1, Math.round(w / 4));
  const ph = Math.max(2, Math.round(h / 4));
  const tramos = colores.length - 1;
  const filas = Array.from({ length: ph }, (_, y) => {
    const t = (y / (ph - 1)) * tramos;
    const i = Math.min(tramos - 1, Math.floor(t));
    return mezclar(colores[i]!, colores[i + 1]!, t - i);
  });
  return png(pw, ph, (_x, y) => filas[y]!);
}

function brillo(w: number, h: number, c: Rgba): Uint8Array {
  const pw = Math.max(2, Math.round(w / 2));
  const ph = Math.max(2, Math.round(h / 2));
  return png(pw, ph, (x, y) => {
    const dx = (x + 0.5) / pw - 0.5;
    const dy = (y + 0.5) / ph - 0.5;
    const d = Math.min(1, Math.hypot(dx, dy) * 2);
    // Caída suave (coseno): sin borde visible.
    const f = (1 + Math.cos(Math.PI * d)) / 2;
    return [c[0], c[1], c[2], Math.round(c[3] * f)];
  });
}

function generar(ref: string): Uint8Array | null {
  const partes = ref.split(":");
  if (partes[0] !== "dnx") return null;
  if (partes[1] === "liso" && partes.length === 3) {
    const c = color(partes[2]!);
    return c ? png(4, 4, () => c) : null;
  }
  if (partes[1] === "lineal" && (partes.length === 5 || partes.length === 6)) {
    const m = medida(partes[2]!);
    const colores = partes.slice(3).map(color);
    if (!m || colores.some((c) => c === null)) return null;
    return lineal(m.w, m.h, colores as Rgba[]);
  }
  if (partes[1] === "brillo" && partes.length === 4) {
    const m = medida(partes[2]!);
    const c = color(partes[3]!);
    return m && c ? brillo(m.w, m.h, c) : null;
  }
  return null;
}

const cache = new Map<string, Uint8Array>();

/**
 * Bytes de un recurso fijo de las plantillas (logo de la cuenta, degradado, brillo o color
 * liso). `null` si la referencia no es de las historias: quien arma la pieza resuelve ahí sus
 * fotos.
 */
export function leerRecursoHistoria(ref: string): Uint8Array | null {
  const logo = LOGOS[ref];
  if (logo) return new Uint8Array(Buffer.from(logo, "base64"));
  const enCache = cache.get(ref);
  if (enCache) return enCache;
  const bytes = generar(ref);
  if (bytes) cache.set(ref, bytes);
  return bytes;
}

// ---------------------------------------------------------------------------
// Armado de referencias (lo usan las plantillas)
// ---------------------------------------------------------------------------

const sinNumeral = (c: string) => c.replace(/^#/, "");

export function refLineal(w: number, h: number, ...colores: string[]): string {
  return `dnx:lineal:${Math.round(w)}x${Math.round(h)}:${colores.map(sinNumeral).join(":")}`;
}

export function refBrillo(w: number, h: number, c: string): string {
  return `dnx:brillo:${Math.round(w)}x${Math.round(h)}:${sinNumeral(c)}`;
}

export function refLiso(c: string): string {
  return `dnx:liso:${sinNumeral(c)}`;
}
