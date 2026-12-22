import { createOpaqueToken, hashOpaqueToken } from "@repo/auth";
import { verifyPkceS256 } from "@/lib/mcp-oauth/pkce";
import { createOAuthService } from "@/lib/mcp-oauth/service";
import type { OAuthStore } from "@/lib/mcp-oauth/store";
import {
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
  type OAuthError,
  type TokenResponse,
} from "@/lib/mcp-oauth/types";
import { ADMIN_SCOPE } from "./config";

/**
 * Los tokens de admin empiezan con este prefijo y en la base se guarda el hash del token ENTERO.
 * Las tablas son las mismas que usa el conector de fotógrafos: el prefijo es lo que separa uno de
 * otro, y como entra en el hash, no se le puede agregar a un token ajeno.
 */
export const ADMIN_TOKEN_PREFIX = "clfa_";

const INVALID_GRANT: OAuthError = {
  error: "invalid_grant",
  error_description: "El código o el token no es válido o venció.",
};

function nuevoToken(): { rawToken: string; tokenHash: string } {
  const rawToken = `${ADMIN_TOKEN_PREFIX}${createOpaqueToken().rawToken}`;
  return { rawToken, tokenHash: hashOpaqueToken(rawToken) };
}

export function createAdminOAuthService(store: OAuthStore, now: () => Date) {
  const base = createOAuthService(store, now);
  const addSeconds = (date: Date, s: number) => new Date(date.getTime() + s * 1000);

  async function mintTokens(clientId: string, userId: number): Promise<TokenResponse> {
    const at = now();
    const access = nuevoToken();
    const refresh = nuevoToken();
    await store.createToken({
      clientId,
      userId,
      accessHash: access.tokenHash,
      accessExpiresAt: addSeconds(at, ACCESS_TOKEN_TTL_SECONDS),
      refreshHash: refresh.tokenHash,
      refreshExpiresAt: addSeconds(at, REFRESH_TOKEN_TTL_SECONDS),
    });
    return {
      access_token: access.rawToken,
      token_type: "Bearer",
      expires_in: ACCESS_TOKEN_TTL_SECONDS,
      refresh_token: refresh.rawToken,
      scope: ADMIN_SCOPE,
    };
  }

  return {
    registerClient: base.registerClient,

    issueCode(input: { clientId: string; userId: number; redirectUri: string; codeChallenge: string }) {
      return base.issueCode({ ...input, scope: ADMIN_SCOPE });
    },

    async exchangeCode(input: {
      code: string;
      clientId: string;
      redirectUri: string;
      codeVerifier: string;
    }): Promise<TokenResponse | OAuthError> {
      // consumeCode marca el código como usado: aunque falle algo después, no se reutiliza.
      const rec = await store.consumeCode(hashOpaqueToken(input.code), now());
      if (!rec) return INVALID_GRANT;
      // Un código emitido en la pantalla de fotógrafos no vale acá.
      if (rec.scope !== ADMIN_SCOPE) return INVALID_GRANT;
      if (rec.expiresAt.getTime() < now().getTime()) return INVALID_GRANT;
      if (rec.clientId !== input.clientId) return INVALID_GRANT;
      if (rec.redirectUri !== input.redirectUri) return INVALID_GRANT;
      if (!verifyPkceS256(input.codeVerifier, rec.codeChallenge)) return INVALID_GRANT;
      return mintTokens(rec.clientId, rec.userId);
    },

    async refresh(input: { refreshToken: string; clientId: string }): Promise<TokenResponse | OAuthError> {
      if (!input.refreshToken.startsWith(ADMIN_TOKEN_PREFIX)) return INVALID_GRANT;
      const rec = await store.findTokenByRefreshHash(hashOpaqueToken(input.refreshToken));
      if (!rec || rec.revokedAt) return INVALID_GRANT;
      if (rec.clientId !== input.clientId) return INVALID_GRANT;
      if (rec.refreshExpiresAt.getTime() < now().getTime()) return INVALID_GRANT;
      // Rotación: el par viejo se revoca (de forma atómica) antes de emitir el nuevo.
      if (!(await store.revokeToken(rec.id, now()))) return INVALID_GRANT;
      return mintTokens(rec.clientId, rec.userId);
    },

    async resolveAccessToken(raw: string): Promise<{ userId: number; tokenId: string } | null> {
      if (!raw.startsWith(ADMIN_TOKEN_PREFIX)) return null;
      const rec = await store.findTokenByAccessHash(hashOpaqueToken(raw));
      if (!rec || rec.revokedAt) return null;
      if (rec.accessExpiresAt.getTime() < now().getTime()) return null;
      await store.touchToken(rec.id, now());
      return { userId: rec.userId, tokenId: rec.id };
    },
  };
}
