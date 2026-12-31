import "server-only";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  adjuntosR2Configurado,
  bucketR2Privado,
  clienteR2Privado,
  esNoEncontrado,
} from "@/lib/ficha/adjuntos-r2";
import {
  MAX_BYTES_FOTO,
  TIPOS_FOTO,
  esClaveDeFotoTp,
  esClaveDeMaterialGeneral,
  esClaveDeSubidaFotoTp,
  extensionDeTipoFoto,
  extensionDeTipoMaterial,
} from "./tp";
import { MAX_BYTES_MATERIAL, TIPOS_MATERIAL } from "./tp-ia";

/**
 * Fotos de la entrega de un TP, en el bucket PRIVADO (sin dominio público): sólo se leen
 * y escriben con enlaces firmados que vencen. Quien llame debe además comprobar con
 * `esClaveDeEntrega` que la clave es de la entrega que corresponde.
 */

const SEGUNDOS_SUBIDA = 600;
const SEGUNDOS_VISTA = 900;

export function almacenTpConfigurado(): boolean {
  return adjuntosR2Configurado();
}

function claveSegura(clave: string): string {
  if (!esClaveDeFotoTp(clave)) throw new Error("La clave de la foto no es válida.");
  return clave;
}

/**
 * Una foto guardada o la subida (todavía sin limpiar) de un TP de fotografía. Sólo para subir,
 * medir, leer y borrar: nunca se firma una vista ni se guarda la versión limpia en una subida.
 */
function claveOSubidaSegura(clave: string): string {
  if (!esClaveDeFotoTp(clave) && !esClaveDeSubidaFotoTp(clave)) throw new Error("La clave de la foto no es válida.");
  return clave;
}

/** PUT firmado por 10 min con tipo y tamaño dentro de la firma. */
export async function urlSubidaFoto(clave: string, tipo: string, tamano: number): Promise<string> {
  claveOSubidaSegura(clave);
  if (!(TIPOS_FOTO as readonly string[]).includes(tipo)) {
    throw new Error("Ese tipo de archivo no se puede subir. Usá JPG, PNG o WebP.");
  }
  if (!clave.endsWith(`.${extensionDeTipoFoto(tipo)}`)) {
    throw new Error("La extensión de la clave no coincide con el tipo de archivo.");
  }
  if (!Number.isFinite(tamano) || tamano <= 0 || tamano > MAX_BYTES_FOTO) {
    throw new Error("La foto está vacía o pesa más de lo permitido.");
  }
  const cmd = new PutObjectCommand({
    Bucket: bucketR2Privado(),
    Key: clave,
    ContentType: tipo,
    ContentLength: tamano,
  });
  return getSignedUrl(clienteR2Privado(), cmd, {
    expiresIn: SEGUNDOS_SUBIDA,
    signableHeaders: new Set(["content-type", "content-length"]),
  });
}

/** GET firmado por 15 min, para mostrar en pantalla. */
export async function urlVistaFoto(clave: string): Promise<string> {
  const cmd = new GetObjectCommand({
    Bucket: bucketR2Privado(),
    Key: claveSegura(clave),
    ResponseContentDisposition: "inline",
  });
  return getSignedUrl(clienteR2Privado(), cmd, { expiresIn: SEGUNDOS_VISTA });
}

/** Tamaño del objeto subido, o null si no existe. */
export async function tamanoFoto(clave: string): Promise<number | null> {
  try {
    const r = await clienteR2Privado().send(
      new HeadObjectCommand({ Bucket: bucketR2Privado(), Key: claveOSubidaSegura(clave) }),
    );
    return typeof r.ContentLength === "number" ? r.ContentLength : null;
  } catch (err) {
    if (esNoEncontrado(err)) return null;
    throw err;
  }
}

/** Guarda la versión limpia (sin metadatos) de una foto de entrega, en una clave nueva. Mismas validaciones que la subida. */
export async function guardarFotoLimpia(clave: string, tipo: string, bytes: Uint8Array): Promise<void> {
  claveSegura(clave);
  if (!(TIPOS_FOTO as readonly string[]).includes(tipo)) {
    throw new Error("Ese tipo de archivo no se puede subir. Usá JPG, PNG o WebP.");
  }
  if (!clave.endsWith(`.${extensionDeTipoFoto(tipo)}`)) {
    throw new Error("La extensión de la clave no coincide con el tipo de archivo.");
  }
  await clienteR2Privado().send(
    new PutObjectCommand({ Bucket: bucketR2Privado(), Key: clave, ContentType: tipo, Body: bytes }),
  );
}

/** Idempotente: borrar algo que ya no está no es un error. */
export async function borrarFoto(clave: string): Promise<void> {
  try {
    await clienteR2Privado().send(
      new DeleteObjectCommand({ Bucket: bucketR2Privado(), Key: claveOSubidaSegura(clave) }),
    );
  } catch (err) {
    if (esNoEncontrado(err)) return;
    throw err;
  }
}

// ── Material del TP (apuntes que la docente le da a la corrección automática) ──

function claveMaterialSegura(clave: string): string {
  if (!esClaveDeMaterialGeneral(clave)) throw new Error("La clave del material no es válida.");
  return clave;
}

/** PUT firmado por 10 min con tipo y tamaño dentro de la firma (hasta MAX_BYTES_MATERIAL). */
export async function urlSubidaMaterial(clave: string, tipo: string, tamano: number): Promise<string> {
  claveMaterialSegura(clave);
  if (!(TIPOS_MATERIAL as readonly string[]).includes(tipo)) {
    throw new Error("Ese tipo de archivo no se puede subir. Usá PDF, JPG, PNG o WebP.");
  }
  if (!clave.endsWith(`.${extensionDeTipoMaterial(tipo)}`)) {
    throw new Error("La extensión de la clave no coincide con el tipo de archivo.");
  }
  if (!Number.isFinite(tamano) || tamano <= 0 || tamano > MAX_BYTES_MATERIAL) {
    throw new Error("El archivo está vacío o pesa más de lo permitido.");
  }
  const cmd = new PutObjectCommand({
    Bucket: bucketR2Privado(),
    Key: clave,
    ContentType: tipo,
    ContentLength: tamano,
  });
  return getSignedUrl(clienteR2Privado(), cmd, {
    expiresIn: SEGUNDOS_SUBIDA,
    signableHeaders: new Set(["content-type", "content-length"]),
  });
}

/** GET firmado por 15 min, para ver el material en pantalla. */
export async function urlVistaMaterial(clave: string): Promise<string> {
  const cmd = new GetObjectCommand({
    Bucket: bucketR2Privado(),
    Key: claveMaterialSegura(clave),
    ResponseContentDisposition: "inline",
  });
  return getSignedUrl(clienteR2Privado(), cmd, { expiresIn: SEGUNDOS_VISTA });
}

/** Idempotente: borrar algo que ya no está no es un error. */
export async function borrarMaterial(clave: string): Promise<void> {
  try {
    await clienteR2Privado().send(
      new DeleteObjectCommand({ Bucket: bucketR2Privado(), Key: claveMaterialSegura(clave) }),
    );
  } catch (err) {
    if (esNoEncontrado(err)) return;
    throw err;
  }
}

/** Lee los bytes de una foto de entrega, de su subida sin limpiar o de un material (nada más). */
export async function leerObjeto(clave: string): Promise<Uint8Array> {
  if (!esClaveDeFotoTp(clave) && !esClaveDeSubidaFotoTp(clave) && !esClaveDeMaterialGeneral(clave)) {
    throw new Error("La clave del archivo no es válida.");
  }
  const r = await clienteR2Privado().send(new GetObjectCommand({ Bucket: bucketR2Privado(), Key: clave }));
  if (!r.Body) throw new Error("El archivo está vacío.");
  return r.Body.transformToByteArray();
}
