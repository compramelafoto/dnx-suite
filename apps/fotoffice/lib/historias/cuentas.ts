import "server-only";
import { prisma } from "@repo/db";
import { createMetaGraphClient, decryptSecret, encryptSecret, tryLoadSocialMasterKeyFromEnv } from "@repo/social-publisher";
import { HANDLES_DNX } from "./proveedores";
import type { Cuenta } from "./plan";

/**
 * Conexión de @dnxestudio y @dnxfotografia con un TOKEN DE USUARIO DEL SISTEMA de Meta
 * (variable `FOTOFFICE_INSTAGRAM_SYSTEM_TOKEN`), igual que CompraMeLaFoto con la suya.
 * Páginas: «DNX Estudio» 340720999117999 (IG 17841411698803966) y «DNX Fotografía»
 * 1536487129734892 (IG 17841406371136701). Se reconocen por nombre de usuario, no por id.
 * Ningún camino de este archivo escribe el token en logs ni en mensajes de error.
 */

const APLICACION = "FOTOFFICE_HISTORIAS";
const VARIABLE_TOKEN = "FOTOFFICE_INSTAGRAM_SYSTEM_TOKEN";
const VARIABLE_CLAVE = "DNX_SOCIAL_VAULT_MASTER_KEY";
const ALCANCE_TOKEN_SISTEMA = "SYSTEM_USER_TOKEN";

export type PaginaConInstagram = {
  id?: string;
  name?: string;
  instagram_business_account?: { id?: string; username?: string } | null;
};
export type CuentaElegida = { igUserId: string; username: string };

/** Puro: de las páginas del token, saca las dos cuentas DNX por nombre de usuario (sin importar mayúsculas). */
export function elegirCuentas(paginas: PaginaConInstagram[]): { ESTUDIO: CuentaElegida | null; FOTOGRAFIA: CuentaElegida | null } {
  const resultado: { ESTUDIO: CuentaElegida | null; FOTOGRAFIA: CuentaElegida | null } = { ESTUDIO: null, FOTOGRAFIA: null };
  for (const pagina of paginas) {
    const ig = pagina.instagram_business_account;
    if (!ig?.id || !ig.username) continue;
    const usuario = ig.username.toLowerCase();
    for (const cuenta of ["ESTUDIO", "FOTOGRAFIA"] as Cuenta[]) {
      if (usuario === HANDLES_DNX[cuenta] && !resultado[cuenta]) {
        resultado[cuenta] = { igUserId: ig.id, username: ig.username };
      }
    }
  }
  return resultado;
}

/** Falta configuración: el mensaje nombra la variable, nunca su valor. */
export class ConexionHistoriasConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConexionHistoriasConfigError";
  }
}

function leerToken(): string {
  const token = process.env[VARIABLE_TOKEN]?.trim();
  if (!token) throw new ConexionHistoriasConfigError(`Falta configurar ${VARIABLE_TOKEN} en Vercel.`);
  return token;
}

function leerClave(): Buffer {
  const clave = tryLoadSocialMasterKeyFromEnv();
  if (!clave) {
    throw new ConexionHistoriasConfigError(`Falta configurar ${VARIABLE_CLAVE} en Vercel: no se puede cifrar el token de Instagram.`);
  }
  return clave;
}

/** `DnxSocialAccountGrant` no tiene unique sobre (cuenta, aplicación): el «upsert» va a mano. */
async function asegurarPermisoDePublicar(socialAccountId: string): Promise<void> {
  const existente = await prisma.dnxSocialAccountGrant.findFirst({
    where: { socialAccountId, application: APLICACION },
    select: { id: true, canPublish: true },
  });
  if (!existente) {
    await prisma.dnxSocialAccountGrant.create({ data: { socialAccountId, application: APLICACION, canPublish: true } });
  } else if (!existente.canPublish) {
    await prisma.dnxSocialAccountGrant.update({ where: { id: existente.id }, data: { canPublish: true } });
  }
}

/**
 * Lee las páginas del token, guarda cifradas las dos cuentas DNX con permiso de publicar y
 * deja sus ids en los ajustes del módulo (la fila de ajustes tiene que existir).
 * `ownerUserId` es el usuario de FOTOFFICE que apretó «Conectar».
 */
export async function conectarCuentasDnx(
  workspaceId: string,
  ownerUserId: number,
): Promise<{ ESTUDIO: "OK" | "FALTA"; FOTOGRAFIA: "OK" | "FALTA" }> {
  const token = leerToken();
  const clave = leerClave();
  const graph = createMetaGraphClient();
  const paginas = await graph.request<{ data?: PaginaConInstagram[] }>(
    "/me/accounts?fields=name,instagram_business_account{id,username}&limit=100",
    { accessToken: token },
  );
  const elegidas = elegirCuentas(paginas.data ?? []);

  const cifrado = encryptSecret(token, clave);
  const ahora = new Date();
  const ids: { ESTUDIO: string | null; FOTOGRAFIA: string | null } = { ESTUDIO: null, FOTOGRAFIA: null };
  for (const cuenta of ["ESTUDIO", "FOTOGRAFIA"] as Cuenta[]) {
    const elegida = elegidas[cuenta];
    if (!elegida) continue;
    const datos = {
      username: elegida.username,
      displayName: cuenta === "ESTUDIO" ? "DNX Estudio" : "DNX Fotografía",
      scopes: [ALCANCE_TOKEN_SISTEMA, "instagram_basic", "instagram_content_publish"],
      status: "ACTIVE" as const,
      expiresAt: null, // los tokens de usuario del sistema «Nunca vence» no vencen
      lastValidatedAt: ahora,
      tokenCiphertext: cifrado.ciphertext,
      tokenNonce: cifrado.nonce,
      tokenAuthTag: cifrado.authTag,
    };
    const guardada = await prisma.dnxSocialAccount.upsert({
      where: { platform_externalAccountId: { platform: "INSTAGRAM", externalAccountId: elegida.igUserId } },
      create: { platform: "INSTAGRAM", ownerUserId, externalAccountId: elegida.igUserId, ...datos },
      update: datos,
    });
    await asegurarPermisoDePublicar(guardada.id);
    ids[cuenta] = guardada.id;
  }

  const cambios: { cuentaEstudioId?: string; cuentaFotografiaId?: string } = {};
  if (ids.ESTUDIO) cambios.cuentaEstudioId = ids.ESTUDIO;
  if (ids.FOTOGRAFIA) cambios.cuentaFotografiaId = ids.FOTOGRAFIA;
  if (Object.keys(cambios).length > 0) {
    // updateMany: si la fila de ajustes no existe todavía, no inventa una (se crea a propósito al lanzar).
    const { count } = await prisma.fotofficeHistoriasAjustes.updateMany({ where: { workspaceId }, data: cambios });
    if (count === 0) {
      throw new Error("Las cuentas se guardaron, pero no existe la fila de ajustes de historias de este espacio: hay que crearla antes de conectar.");
    }
  }
  console.info(`[historias] usuario ${ownerUserId} conectó ${Object.keys(cambios).length} cuenta(s) de Instagram`);
  return { ESTUDIO: ids.ESTUDIO ? "OK" : "FALTA", FOTOGRAFIA: ids.FOTOGRAFIA ? "OK" : "FALTA" };
}

/**
 * Pregunta a Meta por cada cuenta de los ajustes. Si el token se rechaza (error no reintentable,
 * es decir ni de red ni 429/5xx) la cuenta pasa a `EXPIRED`; si responde, a `ACTIVE`.
 * Un error de red o de Meta (5xx) no cambia nada.
 */
export async function verificarCuentasDnx(workspaceId: string): Promise<void> {
  const ajustes = await prisma.fotofficeHistoriasAjustes.findUnique({
    where: { workspaceId },
    select: { cuentaEstudioId: true, cuentaFotografiaId: true },
  });
  if (!ajustes) return;
  const ids = [ajustes.cuentaEstudioId, ajustes.cuentaFotografiaId].filter((x): x is string => !!x);
  if (ids.length === 0) return;
  const clave = leerClave();
  const graph = createMetaGraphClient();
  const cuentas = await prisma.dnxSocialAccount.findMany({ where: { id: { in: ids } } });
  for (const cuenta of cuentas) {
    if (!cuenta.tokenCiphertext || !cuenta.tokenNonce || !cuenta.tokenAuthTag) {
      await prisma.dnxSocialAccount.update({ where: { id: cuenta.id }, data: { status: "EXPIRED" } });
      continue;
    }
    try {
      const token = decryptSecret(
        { ciphertext: cuenta.tokenCiphertext, nonce: cuenta.tokenNonce, authTag: cuenta.tokenAuthTag },
        clave,
      );
      await graph.request(`/${cuenta.externalAccountId}?fields=id,username`, { accessToken: token });
      await prisma.dnxSocialAccount.update({
        where: { id: cuenta.id },
        data: { status: "ACTIVE", lastValidatedAt: new Date() },
      });
    } catch (error) {
      const reintentable = (error as { retryable?: boolean } | null)?.retryable;
      // Sin `retryable` (p. ej. fetch caído, TypeError) tampoco es un rechazo del token: no se toca.
      if (reintentable === false) {
        await prisma.dnxSocialAccount.update({ where: { id: cuenta.id }, data: { status: "EXPIRED" } });
      }
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`[historias] la cuenta @${cuenta.username ?? cuenta.id} no pasó el control: ${msg}`);
    }
  }
}
