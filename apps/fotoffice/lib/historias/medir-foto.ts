import sharp from "sharp";

/** Medidas de una foto para decidir si sirve para una historia. */
export type Medida = {
  /** Promedio de gris, de 0 (negro) a 255 (blanco). */
  brillo: number;
  /** Varianza del laplaciano sobre gris: más alto = más nítida. */
  nitidez: number;
  /** dHash de 64 bits: dos fotos casi iguales tienen hashes cercanos. */
  hash: bigint;
  /** Dimensiones originales, ya con la orientación EXIF aplicada. */
  ancho: number;
  alto: number;
};

const ANCHO_DE_MEDICION = 480;

/** Cantidad de bits distintos entre dos hashes (distancia de Hamming). */
export function distanciaHash(a: bigint, b: bigint): number {
  let x = a ^ b;
  let bits = 0;
  while (x > 0n) {
    bits += Number(x & 1n);
    x >>= 1n;
  }
  return bits;
}

/** dHash: gris 9×8, cada píxel se compara con el de su derecha → 64 bits. */
async function calcularHash(bytes: Buffer): Promise<bigint> {
  const { data } = await sharp(bytes)
    .rotate()
    .greyscale()
    .resize(9, 8, { fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  let hash = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      hash <<= 1n;
      if (data[y * 9 + x] > data[y * 9 + x + 1]) hash |= 1n;
    }
  }
  return hash;
}

export async function medirFoto(bytes: Buffer): Promise<Medida> {
  const meta = await sharp(bytes).metadata();
  const girada = (meta.orientation ?? 1) >= 5; // orientaciones 5–8 intercambian ancho y alto
  const ancho = (girada ? meta.height : meta.width) ?? 0;
  const alto = (girada ? meta.width : meta.height) ?? 0;

  // Gris reducido a 480 px de ancho (sin agrandar): mismo criterio para todas las fotos.
  const { data, info } = await sharp(bytes)
    .rotate()
    .resize({ width: ANCHO_DE_MEDICION, withoutEnlargement: true })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;

  let suma = 0;
  for (let i = 0; i < data.length; i++) suma += data[i];
  const brillo = data.length > 0 ? suma / data.length : 0;

  // Laplaciano 3×3 [0,1,0 / 1,-4,1 / 0,1,0] a mano (sharp recorta los negativos al convolucionar).
  let n = 0;
  let sumaL = 0;
  let sumaL2 = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const l = data[i - w] + data[i + w] + data[i - 1] + data[i + 1] - 4 * data[i];
      sumaL += l;
      sumaL2 += l * l;
      n++;
    }
  }
  const media = n > 0 ? sumaL / n : 0;
  const nitidez = n > 0 ? sumaL2 / n - media * media : 0;

  return { brillo, nitidez, hash: await calcularHash(bytes), ancho, alto };
}

/** `n` elementos repartidos parejo a lo largo, en orden creciente, de punta a punta. */
export function muestrear<T>(fotosEnOrden: T[], n: number): T[] {
  if (n <= 0) return [];
  if (n >= fotosEnOrden.length) return [...fotosEnOrden];
  const salida: T[] = [];
  const paso = fotosEnOrden.length / n;
  for (let i = 0; i < n; i++) {
    // centro del tramo i-ésimo
    salida.push(fotosEnOrden[Math.min(fotosEnOrden.length - 1, Math.floor((i + 0.5) * paso))]);
  }
  return salida;
}
