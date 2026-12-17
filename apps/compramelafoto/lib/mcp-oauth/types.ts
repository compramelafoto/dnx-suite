/** Alcance de lectura del conector ComprameLaFoto (ventas, álbumes, pedidos). */
export const MCP_SCOPE = "clf.read";
/** Alcance de escritura (etapa 2): crear y cambiar álbumes, packs y la parte escolar. */
export const MCP_WRITE_SCOPE = "clf.write";
export const MCP_SUPPORTED_SCOPES = [MCP_SCOPE, MCP_WRITE_SCOPE] as const;

/**
 * Los tokens con permiso de escritura empiezan con este prefijo. Como en la base se guarda el
 * hash del token ENTERO (prefijo incluido), nadie puede agregarle el prefijo a un token de sólo
 * lectura: el hash deja de coincidir y el token no existe. Así el permiso viaja atado al token
 * sin agregar columnas, y los tokens que ya existían (sin prefijo) siguen siendo de lectura.
 */
export const WRITE_TOKEN_PREFIX = "clfw_";

/** Separa un `scope` OAuth en alcances; null si trae alguno que no existe. */
export function parseScopes(raw: string | null | undefined): string[] | null {
  const parts = (raw ?? "").split(/\s+/).filter(Boolean);
  if (parts.length === 0) return [MCP_SCOPE];
  if (!parts.every((p) => (MCP_SUPPORTED_SCOPES as readonly string[]).includes(p))) return null;
  return [...new Set(parts)];
}

/** Lo que el fotógrafo concede: siempre lectura, y escritura sólo si tildó la opción. */
export function grantedScope(allowWrite: boolean): string {
  return allowWrite ? `${MCP_SCOPE} ${MCP_WRITE_SCOPE}` : MCP_SCOPE;
}

export function scopeAllowsWrite(scope: string | null | undefined): boolean {
  return (scope ?? "").split(/\s+/).includes(MCP_WRITE_SCOPE);
}

export const ACCESS_TOKEN_TTL_SECONDS = 3600;
export const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 3600;
export const CODE_TTL_SECONDS = 600;

export type TokenResponse = {
  access_token: string;
  token_type: "Bearer";
  expires_in: 3600;
  refresh_token: string;
  scope: string;
};

export type OAuthError = {
  error: "invalid_grant" | "invalid_client" | "invalid_request";
  error_description: string;
};

export type OAuthClientRecord = {
  id: string;
  name: string;
  redirectUris: string[];
};

export type OAuthCodeRecord = {
  id: string;
  codeHash: string;
  clientId: string;
  userId: number;
  redirectUri: string;
  codeChallenge: string;
  scope: string;
  expiresAt: Date;
  usedAt: Date | null;
};

export type OAuthTokenRecord = {
  id: string;
  clientId: string;
  userId: number;
  accessHash: string;
  accessExpiresAt: Date;
  refreshHash: string;
  refreshExpiresAt: Date;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
};

/** Una conexión activa (par de tokens vigente) con el nombre del cliente registrado. */
export type OAuthConnection = {
  tokenId: string;
  clientName: string;
  createdAt: Date;
  lastUsedAt: Date | null;
};

export function isOAuthError(value: unknown): value is OAuthError {
  return typeof value === "object" && value !== null && "error" in value;
}
