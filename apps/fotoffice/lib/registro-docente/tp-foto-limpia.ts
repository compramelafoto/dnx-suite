import "server-only";
import sharp from "sharp";
import { datosTomaDesdeExif, leerExif, type DatosToma } from "./exif";

/**
 * Privacidad: lee los datos de toma de la foto y devuelve el archivo REESCRITO sin ningún
 * metadato (ni GPS, ni números de serie, ni dueño de la cámara). `sharp` no copia los metadatos
 * si no se le pide `withMetadata`; `rotate()` gira los píxeles según la orientación y la quita.
 * El formato y la resolución se mantienen. Si `sharp` no puede leer el archivo, lanza.
 */
export async function limpiarFoto(
  bytes: Uint8Array,
  tipo: string,
): Promise<{ bytes: Uint8Array; datosToma: DatosToma | null }> {
  const datosToma = datosTomaDesdeExif(leerExif(bytes));
  const imagen = sharp(bytes).rotate();
  const buffer =
    tipo === "image/png"
      ? await imagen.png().toBuffer()
      : tipo === "image/webp"
        ? await imagen.webp({ quality: 92 }).toBuffer()
        : await imagen.jpeg({ quality: 92 }).toBuffer();
  return { bytes: new Uint8Array(buffer), datosToma };
}
