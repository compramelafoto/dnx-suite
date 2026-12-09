import "server-only";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { bucketR2Privado, clienteR2Privado } from "@/lib/ficha/adjuntos-r2";

/** Historias terminadas (JPG/MP4) en el bucket PRIVADO, bajo su propio prefijo `historias/`. Nada es público. */

const SEGUNDOS_URL_HISTORIA = 3600;

function idSeguro(valor: string, que: string): string {
  if (!valor || valor.includes("/") || valor.includes("\\") || valor.includes("..")) throw new Error(`${que} inválido`);
  return valor;
}

export function claveHistoria(workspaceId: string, historiaId: string, ext: "jpg" | "mp4"): string {
  return `historias/${idSeguro(workspaceId, "workspaceId")}/${idSeguro(historiaId, "historiaId")}.${ext}`;
}

function claveDeHistoria(clave: string): string {
  if (!/^historias\/[^/]+\/[^/]+\.(jpg|mp4)$/.test(clave) || clave.includes("..")) throw new Error("Clave de historia inválida");
  return clave;
}

export async function guardarHistoria(clave: string, cuerpo: Buffer, tipo: string): Promise<void> {
  await clienteR2Privado().send(
    new PutObjectCommand({ Bucket: bucketR2Privado(), Key: claveDeHistoria(clave), Body: cuerpo, ContentType: tipo, ContentLength: cuerpo.length }),
  );
}

/** GET firmado (inline) de una historia; vence en 1 hora salvo que se pida otra cosa. */
export async function urlFirmadaHistoria(clave: string, segundos: number = SEGUNDOS_URL_HISTORIA): Promise<string> {
  const cmd = new GetObjectCommand({ Bucket: bucketR2Privado(), Key: claveDeHistoria(clave), ResponseContentDisposition: "inline" });
  return getSignedUrl(clienteR2Privado(), cmd, { expiresIn: segundos });
}
