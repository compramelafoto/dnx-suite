import "server-only";
import {
  CopyObjectCommand,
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

/** `true` si el error de R2 es «el objeto no existe» (NoSuchKey / 404). */
export const esArchivoInexistente = esNoEncontrado;
import { validarArchivoMaterial } from "./planificacion";

/**
 * Archivos de material de la planificación docente (PDF o imágenes) en el bucket PRIVADO de la
 * ficha (mismo cliente y credenciales, ver `lib/ficha/adjuntos-r2.ts`). Nada es público: sólo
 * enlaces firmados que vencen. Las claves salen de `claveMaterialPlan` / `claveMaterialBiblioteca`
 * y viven bajo `registro-docente/`.
 */

const SEGUNDOS_SUBIDA = 600;
const SEGUNDOS_VISTA = 900;

/** Clave del logo de una escuela (PNG o JPEG) en el bucket privado de la planificación. */
export function claveLogoEscuela(escuelaId: string, mime: "image/png" | "image/jpeg"): string {
  return `registro-docente/escuela/${escuelaId}/logo.${mime === "image/png" ? "png" : "jpg"}`;
}

export function almacenPlanConfigurado(): boolean {
  return adjuntosR2Configurado();
}

function claveSegura(clave: string): string {
  if (!/^registro-docente\/[^\x00-\x1f]+$/.test(clave) || clave.includes("..")) {
    throw new Error("Clave de material inválida");
  }
  return clave;
}

/** RFC 5987: además de lo que codifica encodeURIComponent, ' ( ) * ! no pueden ir sueltos. */
function codificarNombre(nombre: string): string {
  const limpio = nombre.replace(/[\r\n"\\/]/g, "_").trim().slice(0, 150) || "archivo";
  return encodeURIComponent(limpio).replace(/['()*!]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** PUT firmado por 600 s. Tipo y tamaño quedan dentro de la firma. */
export async function urlSubidaMaterial(clave: string, mime: string, tamano: number): Promise<string> {
  const error = validarArchivoMaterial(mime, tamano);
  if (error) throw new Error(error);
  const cmd = new PutObjectCommand({
    Bucket: bucketR2Privado(),
    Key: claveSegura(clave),
    ContentType: mime,
    ContentLength: tamano,
  });
  return getSignedUrl(clienteR2Privado(), cmd, {
    expiresIn: SEGUNDOS_SUBIDA,
    signableHeaders: new Set(["content-type", "content-length"]),
  });
}

/** GET firmado por 900 s para ver el archivo en el navegador (inline). */
export async function urlVistaMaterial(clave: string, nombreArchivo: string): Promise<string> {
  const cmd = new GetObjectCommand({
    Bucket: bucketR2Privado(),
    Key: claveSegura(clave),
    ResponseContentDisposition: `inline; filename*=UTF-8''${codificarNombre(nombreArchivo)}`,
  });
  return getSignedUrl(clienteR2Privado(), cmd, { expiresIn: SEGUNDOS_VISTA });
}

/** GET firmado por 900 s que fuerza la descarga (attachment). */
export async function urlDescargaMaterial(clave: string, nombre: string): Promise<string> {
  const cmd = new GetObjectCommand({
    Bucket: bucketR2Privado(),
    Key: claveSegura(clave),
    ResponseContentDisposition: `attachment; filename*=UTF-8''${codificarNombre(nombre)}`,
  });
  return getSignedUrl(clienteR2Privado(), cmd, { expiresIn: SEGUNDOS_VISTA });
}

/** Baja el objeto entero a memoria. */
export async function leerArchivoMaterial(clave: string): Promise<Uint8Array> {
  const r = await clienteR2Privado().send(new GetObjectCommand({ Bucket: bucketR2Privado(), Key: claveSegura(clave) }));
  if (!r.Body) throw new Error("Archivo vacío en el almacenamiento");
  return r.Body.transformToByteArray();
}

/** Sube bytes desde el servidor (lo usa el cuadernillo para guardar su PDF armado). */
export async function guardarArchivoMaterial(clave: string, bytes: Uint8Array, mime: string): Promise<void> {
  await clienteR2Privado().send(
    new PutObjectCommand({ Bucket: bucketR2Privado(), Key: claveSegura(clave), Body: bytes, ContentType: mime }),
  );
}

/** Tamaño del objeto subido, o null si no existe. */
export async function tamanoMaterial(clave: string): Promise<number | null> {
  try {
    const r = await clienteR2Privado().send(
      new HeadObjectCommand({ Bucket: bucketR2Privado(), Key: claveSegura(clave) }),
    );
    return typeof r.ContentLength === "number" ? r.ContentLength : null;
  } catch (err) {
    if (esNoEncontrado(err)) return null;
    throw err;
  }
}

/** Copia un objeto a otra clave dentro del mismo bucket. */
export async function copiarMaterial(origen: string, destino: string): Promise<void> {
  const bucket = bucketR2Privado();
  const origenCodificado = claveSegura(origen).split("/").map(encodeURIComponent).join("/");
  await clienteR2Privado().send(
    new CopyObjectCommand({
      Bucket: bucket,
      Key: claveSegura(destino),
      CopySource: `${bucket}/${origenCodificado}`,
    }),
  );
}

/** Idempotente: borrar algo que ya no está no es un error. */
export async function borrarArchivoMaterial(clave: string): Promise<void> {
  try {
    await clienteR2Privado().send(new DeleteObjectCommand({ Bucket: bucketR2Privado(), Key: claveSegura(clave) }));
  } catch (err) {
    if (esNoEncontrado(err)) return;
    throw err;
  }
}
