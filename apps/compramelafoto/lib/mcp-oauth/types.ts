/** Alcance único del conector ComprameLaFoto (sólo lectura). */
export const MCP_SCOPE = "clf.read";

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
