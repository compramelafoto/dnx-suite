import "server-only";
import { prisma } from "@repo/db";
import { cargarCuentaDeSmugmug, type CuentaUsable } from "@/lib/integrations/smugmug/credentials";
import { albumesDeCarpeta, carpetasDe } from "@/lib/integrations/smugmug/cuenta";
import type { AlbumDeSmugmug, CarpetaDeSmugmug, Fallo } from "@/lib/integrations/smugmug/cuenta";
import type { CarpetaGuardada } from "./carpeta-ong";

/**
 * La base y la red para lo de la carpeta de cada ONG. Las reglas viven en `carpeta-ong.ts`, que
 * se prueba sin una ni otra; acá sólo se conectan los cables.
 *
 * **Toda consulta lleva `workspaceId`.** La carpeta de una ONG de una institución no se lee ni se
 * pisa desde otra, ni siquiera entrando por la dirección directa.
 */

export type CarpetaDeOng = {
  folderUrlPath: string;
  folderUri: string;
  folderName: string;
  folderPrivacy: string | null;
};

export async function leerCarpetaDeOng(
  workspaceId: string,
  clientId: string,
): Promise<CarpetaDeOng | null> {
  const fila = await prisma.coverageGalleryFolder.findUnique({
    where: { workspaceId_clientId: { workspaceId, clientId } },
    select: { folderUrlPath: true, folderUri: true, folderName: true, folderPrivacy: true },
  });
  return fila ?? null;
}

export async function guardarCarpetaDeOng(datos: CarpetaGuardada): Promise<void> {
  const { workspaceId, clientId, ...resto } = datos;
  await prisma.coverageGalleryFolder.upsert({
    where: { workspaceId_clientId: { workspaceId, clientId } },
    create: { workspaceId, clientId, ...resto },
    update: resto,
  });
}

/** Deja de apuntar a ninguna carpeta. Lo que ya se creó en SmugMug no se toca. */
export async function olvidarCarpetaDeOng(workspaceId: string, clientId: string): Promise<void> {
  await prisma.coverageGalleryFolder.deleteMany({ where: { workspaceId, clientId } });
}

/** La cuenta conectada de la institución, o `null` si no hay ninguna usable. */
export async function cuentaDeLaInstitucion(workspaceId: string): Promise<CuentaUsable | null> {
  return cargarCuentaDeSmugmug(workspaceId);
}

export type ListadoDeCarpetas =
  | { ok: true; carpetas: CarpetaDeSmugmug[]; hayMas: boolean }
  | Fallo
  | { ok: false; motivo: "SIN_CUENTA"; detalle: null };

/**
 * Las carpetas que cuelgan de una, para elegir. `urlPath` nulo es la raíz de la cuenta.
 *
 * Se navega de a un nivel y no se trae el árbol entero: la cuenta de Foto Positiva tiene años de
 * material, y traerlo todo sería lento y además pondría a la vista cosas que no hacen falta para
 * elegir una carpeta.
 */
export async function carpetasParaElegir(
  workspaceId: string,
  urlPath: string | null,
): Promise<ListadoDeCarpetas> {
  const cuenta = await cuentaDeLaInstitucion(workspaceId);
  if (!cuenta) return { ok: false, motivo: "SIN_CUENTA", detalle: null };
  return carpetasDe(cuenta.nickName, urlPath, cuenta.credencial);
}

export type ListadoDeAlbumes =
  | { ok: true; albumes: AlbumDeSmugmug[]; hayMas: boolean }
  | Fallo
  | { ok: false; motivo: "SIN_CUENTA"; detalle: null };

/** Los álbumes de una carpeta, para emparejar una entrega con el suyo. */
export async function albumesParaEmparejar(
  workspaceId: string,
  urlPath: string | null,
): Promise<ListadoDeAlbumes> {
  const cuenta = await cuentaDeLaInstitucion(workspaceId);
  if (!cuenta) return { ok: false, motivo: "SIN_CUENTA", detalle: null };
  return albumesDeCarpeta(cuenta.nickName, urlPath, cuenta.credencial);
}
