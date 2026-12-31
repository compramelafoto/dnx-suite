import "server-only";
import { prisma } from "@repo/db";
import { MAX_BYTES_LOGO, detectarMimeLogo, type LogoEscuela } from "./documento-pdf";
import { borrarArchivoMaterial, claveLogoEscuela, guardarArchivoMaterial, leerArchivoMaterial, urlVistaMaterial } from "./plan-almacen";

/**
 * Logo de la escuela para los documentos impresos. `logoClave` y `logoMime` se leen y escriben con
 * tipos mínimos porque el cliente de Prisma se regenera junto con la migración del banco de consignas.
 */

type FilaLogo = { logoClave: string | null; logoMime: string | null };
type BaseLogo = {
  docenteEscuela: {
    findFirst(a: { where: { id: string; workspaceId: string }; select: { logoClave: true; logoMime: true } }): Promise<FilaLogo | null>;
    updateMany(a: { where: { id: string; workspaceId: string }; data: FilaLogo }): Promise<{ count: number }>;
  };
};
const db = () => prisma as unknown as BaseLogo;

export type ResultadoLogo = { ok: true } | { ok: false; error: string };

/** Valida con los bytes (no con el tipo que informa el navegador) y guarda; reemplaza el logo anterior. */
export async function guardarLogoEscuela(workspaceId: string, escuelaId: string, bytes: Uint8Array): Promise<ResultadoLogo> {
  if (bytes.length === 0) return { ok: false, error: "Elegí una imagen para el logo." };
  if (bytes.length > MAX_BYTES_LOGO) return { ok: false, error: "El logo no puede pesar más de 1 MB." };
  const mime = detectarMimeLogo(bytes);
  if (!mime) return { ok: false, error: "El logo tiene que ser una imagen PNG o JPG." };
  const actual = await db().docenteEscuela.findFirst({ where: { id: escuelaId, workspaceId }, select: { logoClave: true, logoMime: true } });
  if (!actual) throw new Error("NO_EXISTE");
  const clave = claveLogoEscuela(escuelaId, mime);
  await guardarArchivoMaterial(clave, bytes, mime);
  await db().docenteEscuela.updateMany({ where: { id: escuelaId, workspaceId }, data: { logoClave: clave, logoMime: mime } });
  // Si cambió de PNG a JPG, la clave vieja queda huérfana: se borra (si falla, no importa).
  if (actual.logoClave && actual.logoClave !== clave) await borrarArchivoMaterial(actual.logoClave).catch(() => {});
  return { ok: true };
}

export async function quitarLogoEscuela(workspaceId: string, escuelaId: string): Promise<void> {
  const actual = await db().docenteEscuela.findFirst({ where: { id: escuelaId, workspaceId }, select: { logoClave: true, logoMime: true } });
  if (!actual) throw new Error("NO_EXISTE");
  await db().docenteEscuela.updateMany({ where: { id: escuelaId, workspaceId }, data: { logoClave: null, logoMime: null } });
  if (actual.logoClave) await borrarArchivoMaterial(actual.logoClave).catch(() => {});
}

/** Dirección firmada para mostrar el logo en la ficha, o null si no hay (o no se puede firmar). */
export async function vistaLogoEscuela(logoClave: string | null): Promise<string | null> {
  if (!logoClave) return null;
  try {
    return await urlVistaMaterial(logoClave, "logo");
  } catch {
    return null;
  }
}

/** Los bytes del logo para el PDF; null si no hay o no se puede leer (el PDF sale sin logo). */
export async function leerLogoEscuela(f: FilaLogo): Promise<LogoEscuela | null> {
  if (!f.logoClave) return null;
  try {
    const bytes = await leerArchivoMaterial(f.logoClave);
    const mime = detectarMimeLogo(bytes);
    return mime ? { bytes, mime } : null;
  } catch {
    return null;
  }
}
