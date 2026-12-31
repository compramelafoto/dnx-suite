import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { createOpaqueToken, hashOpaqueToken } from "@repo/auth";
import { prisma } from "@repo/db";
import { ALCANCE } from "./config";

/**
 * Autorización del conector: códigos de un solo uso con PKCE y tokens de acceso (1 h) y de
 * renovación (30 días). En la base sólo se guardan hashes. El prefijo entra en el hash y se exige
 * siempre: un token de otro conector que use las mismas tablas no sirve acá.
 */
export const PREFIJO_TOKEN = "ffo_";
export const SEGUNDOS_ACCESO = 3600;
const SEGUNDOS_RENOVACION = 30 * 24 * 3600;
const SEGUNDOS_CODIGO = 600;

export type ErrorOAuth = { error: "invalid_grant" | "invalid_client" | "invalid_request"; error_description: string };
export type Tokens = { access_token: string; token_type: "Bearer"; expires_in: number; refresh_token: string; scope: string };
export const esErrorOAuth = (v: unknown): v is ErrorOAuth => typeof v === "object" && v !== null && "error" in v;

const NO_VALE: ErrorOAuth = { error: "invalid_grant", error_description: "El código o el token no es válido o venció." };
const mas = (d: Date, segundos: number) => new Date(d.getTime() + segundos * 1000);

/** PKCE S256: challenge = base64url(SHA-256(verifier)), sin relleno. */
function pkceValido(verifier: string, challenge: string): boolean {
  if (!verifier || !challenge) return false;
  const a = Buffer.from(createHash("sha256").update(verifier).digest("base64url"));
  const b = Buffer.from(challenge);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** ¿La dirección de regreso es de Claude (claude.ai, claude.com o un subdominio)? */
export function vuelveAClaude(uri: string): boolean {
  try {
    const u = new URL(uri);
    const host = u.hostname.toLowerCase();
    return u.protocol === "https:" && !u.hash && !u.username && !u.password && ["claude.ai", "claude.com"].some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

function nuevoToken(): { token: string; hash: string } {
  const token = `${PREFIJO_TOKEN}${createOpaqueToken().rawToken}`;
  return { token, hash: hashOpaqueToken(token) };
}

async function emitir(clientId: string, userId: number, ahora: Date): Promise<Tokens> {
  const acceso = nuevoToken();
  const renovacion = nuevoToken();
  await prisma.mcpOAuthToken.create({
    data: {
      clientId, userId, accessHash: acceso.hash, accessExpiresAt: mas(ahora, SEGUNDOS_ACCESO), refreshHash: renovacion.hash, refreshExpiresAt: mas(ahora, SEGUNDOS_RENOVACION),
    },
  });
  return { access_token: acceso.token, token_type: "Bearer", expires_in: SEGUNDOS_ACCESO, refresh_token: renovacion.token, scope: ALCANCE };
}

export async function registrarCliente(p: { nombre: unknown; redirectUris: unknown }): Promise<{ client_id: string; client_name: string; redirect_uris: string[] } | ErrorOAuth> {
  const uris = p.redirectUris;
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > 10 || !uris.every((u): u is string => typeof u === "string" && u.length <= 500 && vuelveAClaude(u))) {
    return { error: "invalid_request", error_description: "redirect_uris debe tener direcciones de Claude." };
  }
  const name = (typeof p.nombre === "string" ? p.nombre.trim().slice(0, 100) : "") || "Claude";
  const c = await prisma.mcpOAuthClient.create({ data: { name, redirectUris: uris } });
  return { client_id: c.id, client_name: c.name, redirect_uris: c.redirectUris };
}

export async function clienteOAuth(id: string): Promise<{ id: string; name: string; redirectUris: string[] } | null> {
  return id ? await prisma.mcpOAuthClient.findUnique({ where: { id }, select: { id: true, name: true, redirectUris: true } }) : null;
}

/** Sólo se llama con una decisión «consent» recién validada (`autorizar.ts`). */
export async function emitirCodigo(p: { clientId: string; userId: number; redirectUri: string; codeChallenge: string }, ahora: Date): Promise<string> {
  const { rawToken, tokenHash } = createOpaqueToken();
  await prisma.mcpOAuthCode.create({ data: { ...p, codeHash: tokenHash, scope: ALCANCE, expiresAt: mas(ahora, SEGUNDOS_CODIGO) } });
  return rawToken;
}

export async function canjearCodigo(p: { code: string; clientId: string; redirectUri: string; codeVerifier: string }, ahora: Date): Promise<Tokens | ErrorOAuth> {
  const codeHash = hashOpaqueToken(p.code);
  // Se marca usado antes de mirarlo: aunque algo no coincida, no se puede volver a probar.
  const tomado = await prisma.mcpOAuthCode.updateMany({ where: { codeHash, usedAt: null, scope: ALCANCE }, data: { usedAt: ahora } });
  if (tomado.count !== 1) return NO_VALE;
  const c = await prisma.mcpOAuthCode.findUnique({ where: { codeHash } });
  if (!c || c.expiresAt.getTime() < ahora.getTime() || c.clientId !== p.clientId || c.redirectUri !== p.redirectUri || !pkceValido(p.codeVerifier, c.codeChallenge)) return NO_VALE;
  return emitir(c.clientId, c.userId, ahora);
}

export async function renovar(p: { refreshToken: string; clientId: string }, ahora: Date): Promise<Tokens | ErrorOAuth> {
  if (!p.refreshToken.startsWith(PREFIJO_TOKEN)) return NO_VALE;
  const t = await prisma.mcpOAuthToken.findUnique({ where: { refreshHash: hashOpaqueToken(p.refreshToken) } });
  if (!t || t.revokedAt || t.clientId !== p.clientId || t.refreshExpiresAt.getTime() < ahora.getTime()) return NO_VALE;
  // Rotación: el par viejo se anula (una sola vez) antes de emitir el nuevo.
  const anulado = await prisma.mcpOAuthToken.updateMany({ where: { id: t.id, revokedAt: null }, data: { revokedAt: ahora } });
  return anulado.count === 1 ? emitir(t.clientId, t.userId, ahora) : NO_VALE;
}

export async function leerAcceso(token: string, ahora: Date): Promise<{ userId: number; clientId: string; tokenId: string } | null> {
  if (!token.startsWith(PREFIJO_TOKEN)) return null;
  const t = await prisma.mcpOAuthToken.findUnique({ where: { accessHash: hashOpaqueToken(token) } });
  if (!t || t.revokedAt || t.accessExpiresAt.getTime() < ahora.getTime()) return null;
  await prisma.mcpOAuthToken.updateMany({ where: { id: t.id }, data: { lastUsedAt: ahora } });
  return { userId: t.userId, clientId: t.clientId, tokenId: t.id };
}
