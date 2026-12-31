import {
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { bucketName, getClient } from "@/lib/archivos";

/**
 * Imágenes de una verificación que quedó en revisión. Sólo existen mientras alguien tiene que
 * mirarlas: se borran al decidir, o a los 30 días (cron diario). Las aprobadas o rechazadas
 * automáticamente nunca se guardan.
 */
export const DIAS_GUARDADO = 30;
const prefijo = (verificationId: number) => `identidad/${verificationId}/`;

export type ArchivoRevision = { nombre: string; datos: Buffer; tipo: string };

export async function guardarParaRevision(
  verificationId: number,
  archivos: ArchivoRevision[],
  resumen: object,
): Promise<void> {
  const c = getClient();
  const Bucket = bucketName();
  await borrarRevision(verificationId);
  await Promise.all([
    ...archivos.map((a) =>
      c.send(
        new PutObjectCommand({
          Bucket,
          Key: `${prefijo(verificationId)}${a.nombre}`,
          Body: a.datos,
          ContentType: a.tipo,
        }),
      ),
    ),
    c.send(
      new PutObjectCommand({
        Bucket,
        Key: `${prefijo(verificationId)}datos.json`,
        Body: JSON.stringify(resumen),
        ContentType: "application/json",
      }),
    ),
  ]);
}

async function listar(prefix: string) {
  const r = await getClient().send(new ListObjectsV2Command({ Bucket: bucketName(), Prefix: prefix }));
  return r.Contents ?? [];
}

/** Enlaces firmados de 10 minutos a cada imagen, y lo que se leyó del DNI. */
export async function verRevision(
  verificationId: number,
): Promise<{ imagenes: { nombre: string; url: string }[]; resumen: Record<string, unknown> | null }> {
  const c = getClient();
  const Bucket = bucketName();
  const objetos = await listar(prefijo(verificationId));
  let resumen: Record<string, unknown> | null = null;
  const imagenes: { nombre: string; url: string }[] = [];
  for (const o of objetos) {
    if (!o.Key) continue;
    const nombre = o.Key.slice(prefijo(verificationId).length);
    if (nombre === "datos.json") {
      const r = await c.send(new GetObjectCommand({ Bucket, Key: o.Key }));
      resumen = JSON.parse((await r.Body?.transformToString()) ?? "null");
    } else {
      imagenes.push({ nombre, url: await getSignedUrl(c, new GetObjectCommand({ Bucket, Key: o.Key }), { expiresIn: 600 }) });
    }
  }
  imagenes.sort((a, b) => a.nombre.localeCompare(b.nombre));
  return { imagenes, resumen };
}

async function borrarClaves(claves: string[]) {
  for (let i = 0; i < claves.length; i += 1000) {
    await getClient().send(
      new DeleteObjectsCommand({
        Bucket: bucketName(),
        Delete: { Objects: claves.slice(i, i + 1000).map((Key) => ({ Key })) },
      }),
    );
  }
}

export async function borrarRevision(verificationId: number): Promise<void> {
  const claves = (await listar(prefijo(verificationId))).map((o) => o.Key).filter((k): k is string => !!k);
  if (claves.length) await borrarClaves(claves);
}

/** Borra todo lo de identidad con más de 30 días. Devuelve cuántos archivos borró. */
export async function purgarRevisionesViejas(ahora = new Date()): Promise<number> {
  const limite = ahora.getTime() - DIAS_GUARDADO * 24 * 60 * 60 * 1000;
  const viejas = (await listar("identidad/"))
    .filter((o) => o.Key && o.LastModified && o.LastModified.getTime() < limite)
    .map((o) => o.Key as string);
  if (viejas.length) await borrarClaves(viejas);
  return viejas.length;
}
