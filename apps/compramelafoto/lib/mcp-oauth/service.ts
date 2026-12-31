import { createOpaqueToken, hashOpaqueToken } from "@repo/auth";
import { isAllowedRedirectUri, verifyPkceS256 } from "./pkce";
import type { OAuthStore } from "./store";
import {
  ACCESS_TOKEN_TTL_SECONDS,
  CODE_TTL_SECONDS,
  MCP_SCOPE,
  REFRESH_TOKEN_TTL_SECONDS,
  WRITE_TOKEN_PREFIX,
  grantedScope,
  scopeAllowsWrite,
  type OAuthConnection,
  type OAuthError,
  type TokenResponse,
} from "./types";

const MAX_REDIRECT_URIS = 10;

function err(error: OAuthError["error"], error_description: string): OAuthError {
  return { error, error_description };
}

/** Token con el prefijo de escritura si corresponde, y su hash (del texto completo). */
function prefixed(raw: string, write: boolean): { rawToken: string; tokenHash: string } {
  const rawToken = write ? `${WRITE_TOKEN_PREFIX}${raw}` : raw;
  return { rawToken, tokenHash: hashOpaqueToken(rawToken) };
}

const INVALID_GRANT = err("invalid_grant", "El código o el token no es válido o venció.");

export function createOAuthService(store: OAuthStore, now: () => Date) {
  const addSeconds = (date: Date, s: number) => new Date(date.getTime() + s * 1000);

  async function mintTokens(
    clientId: string,
    userId: number,
    scope: string,
  ): Promise<TokenResponse> {
    const at = now();
    const write = scopeAllowsWrite(scope);
    const access = prefixed(createOpaqueToken().rawToken, write);
    const refresh = prefixed(createOpaqueToken().rawToken, write);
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
      scope,
    };
  }

  return {
    async registerClient(input: {
      client_name?: string;
      redirect_uris: string[];
    }): Promise<{ client_id: string; client_name: string; redirect_uris: string[] } | OAuthError> {
      const uris = input.redirect_uris;
      if (
        !Array.isArray(uris) ||
        uris.length === 0 ||
        uris.length > MAX_REDIRECT_URIS ||
        !uris.every((u) => typeof u === "string" && isAllowedRedirectUri(u))
      ) {
        return err("invalid_request", "redirect_uris debe tener URLs https válidas, sin fragmento.");
      }
      const name = (input.client_name ?? "").trim().slice(0, 100) || "Cliente MCP";
      const client = await store.createClient({ name, redirectUris: uris });
      return { client_id: client.id, client_name: client.name, redirect_uris: client.redirectUris };
    },

    async issueCode(input: {
      clientId: string;
      userId: number;
      redirectUri: string;
      codeChallenge: string;
      scope: string;
    }): Promise<string | OAuthError> {
      const client = await store.getClient(input.clientId);
      if (!client) return err("invalid_client", "El cliente no está registrado.");
      if (!client.redirectUris.includes(input.redirectUri)) {
        return err("invalid_request", "redirect_uri no coincide con las registradas del cliente.");
      }
      if (!input.codeChallenge) {
        return err("invalid_request", "Falta code_challenge (PKCE S256).");
      }
      const { rawToken, tokenHash } = createOpaqueToken();
      await store.createCode({
        codeHash: tokenHash,
        clientId: input.clientId,
        userId: input.userId,
        redirectUri: input.redirectUri,
        codeChallenge: input.codeChallenge,
        scope: input.scope || MCP_SCOPE,
        expiresAt: addSeconds(now(), CODE_TTL_SECONDS),
      });
      return rawToken;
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
      if (rec.expiresAt.getTime() < now().getTime()) return INVALID_GRANT;
      if (rec.clientId !== input.clientId) return INVALID_GRANT;
      if (rec.redirectUri !== input.redirectUri) return INVALID_GRANT;
      if (!verifyPkceS256(input.codeVerifier, rec.codeChallenge)) return INVALID_GRANT;
      return mintTokens(rec.clientId, rec.userId, rec.scope);
    },

    async refresh(input: {
      refreshToken: string;
      clientId: string;
    }): Promise<TokenResponse | OAuthError> {
      const rec = await store.findTokenByRefreshHash(hashOpaqueToken(input.refreshToken));
      if (!rec || rec.revokedAt) return INVALID_GRANT;
      if (rec.clientId !== input.clientId) return INVALID_GRANT;
      if (rec.refreshExpiresAt.getTime() < now().getTime()) return INVALID_GRANT;
      // Rotación: el par viejo se revoca (de forma atómica) antes de emitir el nuevo.
      if (!(await store.revokeToken(rec.id, now()))) return INVALID_GRANT;
      // El permiso sigue al token: un refresh de escritura emite otro par de escritura.
      return mintTokens(rec.clientId, rec.userId, grantedScope(input.refreshToken.startsWith(WRITE_TOKEN_PREFIX)));
    },

    async resolveAccessToken(raw: string): Promise<{ userId: number; tokenId: string; canWrite: boolean } | null> {
      if (!raw) return null;
      const rec = await store.findTokenByAccessHash(hashOpaqueToken(raw));
      if (!rec || rec.revokedAt) return null;
      if (rec.accessExpiresAt.getTime() < now().getTime()) return null;
      await store.touchToken(rec.id, now());
      return { userId: rec.userId, tokenId: rec.id, canWrite: raw.startsWith(WRITE_TOKEN_PREFIX) };
    },

    async listConnections(userId: number): Promise<OAuthConnection[]> {
      return store.listActiveConnections(userId, now());
    },

    async revoke(tokenId: string, userId: number): Promise<void> {
      await store.revokeToken(tokenId, now(), userId);
    },
  };
}

export type OAuthService = ReturnType<typeof createOAuthService>;
