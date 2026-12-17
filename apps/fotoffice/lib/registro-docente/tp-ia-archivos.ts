import "server-only";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { leerObjeto } from "./tp-almacen";
import { CALIDAD_JPEG_IA, LADO_MAX_IMAGEN_IA, MAX_BYTES_PEDIDO_IA } from "./tp-ia";
import { leerDatosToma, leerDatosTomaAlumno } from "./exif";
import type { AdjuntoIa, FotoParaIa } from "./tp-ia-pedido";

/** Prepara el material y las fotos para mandarlos a la corrección automática. */

/** Cantidad de páginas de un PDF; lanza `PDF_INVALIDO` si no se puede abrir. */
export async function contarPaginasPdf(bytes: Uint8Array): Promise<number> {
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    return doc.getPageCount();
  } catch {
    throw new Error("PDF_INVALIDO");
  }
}

/** Rota según EXIF, achica a `LADO_MAX_IMAGEN_IA` de lado mayor y devuelve JPEG. */
export async function imagenParaIa(bytes: Uint8Array): Promise<Uint8Array> {
  const salida = await sharp(bytes)
    .rotate()
    .resize(LADO_MAX_IMAGEN_IA, LADO_MAX_IMAGEN_IA, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: CALIDAD_JPEG_IA })
    .toBuffer();
  return new Uint8Array(salida.buffer, salida.byteOffset, salida.byteLength);
}

const aBase64 = (b: Uint8Array) => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString("base64");

export type ResultadoAdjuntos =
  | { ok: true; material: AdjuntoIa[]; fotos: AdjuntoIa[]; bytes: number }
  | { ok: false; motivo: string };

/**
 * Lee el material y las fotos, achica las imágenes y arma los adjuntos. `bytes` es lo que pesa
 * todo, crudo (antes de base64); si pasa de `MAX_BYTES_PEDIDO_IA` devuelve un motivo en palabras
 * de la docente.
 */
export async function adjuntosParaIa(
  material: { clave: string; tipo: string; titulo: string }[],
  fotos: { clave: string }[],
  leer: (clave: string) => Promise<Uint8Array> = leerObjeto,
): Promise<ResultadoAdjuntos> {
  let bytes = 0;
  const adjMaterial: AdjuntoIa[] = [];
  for (const m of material) {
    const crudo = await leer(m.clave);
    if (m.tipo === "application/pdf") {
      bytes += crudo.byteLength;
      adjMaterial.push({ tipo: "pdf", mediaType: "application/pdf", base64: aBase64(crudo), titulo: m.titulo });
    } else {
      const jpg = await imagenParaIa(crudo);
      bytes += jpg.byteLength;
      adjMaterial.push({ tipo: "imagen", mediaType: "image/jpeg", base64: aBase64(jpg), titulo: m.titulo });
    }
  }
  const adjFotos: AdjuntoIa[] = [];
  for (const f of fotos) {
    const jpg = await imagenParaIa(await leer(f.clave));
    bytes += jpg.byteLength;
    adjFotos.push({ tipo: "imagen", mediaType: "image/jpeg", base64: aBase64(jpg) });
  }
  if (bytes > MAX_BYTES_PEDIDO_IA) {
    return {
      ok: false,
      motivo:
        "El material del TP y las fotos de la entrega pesan demasiado juntos para la corrección automática. Probá con menos material o con fotos más livianas, o corregí a mano.",
    };
  }
  return { ok: true, material: adjMaterial, fotos: adjFotos, bytes };
}

/**
 * Las fotos de un TP de fotografía con lo que las acompaña. `adjuntos` y `archivos` vienen en el
 * mismo orden (`orden` ascendente): el número de cada foto es su posición. Los datos se leen con
 * cuidado porque son Json de la base.
 */
export function fotosParaIa(
  adjuntos: AdjuntoIa[],
  archivos: { epigrafe: string | null; datosToma: unknown; datosTomaAlumno: unknown }[],
): FotoParaIa[] {
  return adjuntos.map((a, i) => {
    const archivo = archivos[i];
    return {
      ...a,
      numero: i + 1,
      epigrafe: archivo?.epigrafe?.trim() || null,
      datosToma: leerDatosToma(archivo?.datosToma),
      datosTomaAlumno: leerDatosTomaAlumno(archivo?.datosTomaAlumno),
    };
  });
}
