import type { AuthUser } from "@/lib/auth";
import { isClaudeRedirectHost, type AuthorizeDecision } from "@/lib/mcp-oauth/authorize";
import { ADMIN_SCOPE, puedeUsarAdmin } from "./config";

export const ADMIN_AUTHORIZE_PATH = "/conectar/claude-admin";

function invalid(message: string): AuthorizeDecision {
  return { kind: "invalid", message };
}

/**
 * Decide qué mostrar en la pantalla de autorización del conector de admin. Es pura: no toca la
 * base ni redirige. `client` es el cliente registrado (o null si no existe).
 */
export function decideAdminAuthorize(
  params: URLSearchParams,
  user: Pick<AuthUser, "id" | "role"> | null,
  client: { name?: string; redirectUris: string[] } | null,
): AuthorizeDecision {
  if (!client) return invalid("El cliente que pidió la conexión no está registrado.");

  const redirectUri = params.get("redirect_uri")?.trim() ?? "";
  if (!redirectUri || !client.redirectUris.includes(redirectUri)) {
    return invalid("La dirección de regreso no coincide con la registrada.");
  }
  // Cualquiera puede registrar un cliente: acá no alcanza con avisar, sólo se vuelve a Claude.
  if (!isClaudeRedirectHost(redirectUri)) return invalid("Este conector sólo se puede usar desde Claude.");
  if (params.get("response_type") !== "code") {
    return invalid("Tipo de respuesta no soportado.");
  }
  if (params.get("code_challenge_method") !== "S256") {
    return invalid("Falta la protección PKCE (S256).");
  }
  const codeChallenge = params.get("code_challenge")?.trim() ?? "";
  if (!codeChallenge) return invalid("Falta la protección PKCE (code_challenge).");

  const scopes = (params.get("scope") ?? "").split(/\s+/).filter(Boolean);
  if (!scopes.every((s) => s === ADMIN_SCOPE)) return invalid("Alcance no soportado.");

  if (!user) {
    const back = `${ADMIN_AUTHORIZE_PATH}?${params.toString()}`;
    return { kind: "login", loginUrl: `/login?redirect=${encodeURIComponent(back)}` };
  }
  if (!puedeUsarAdmin(user)) return { kind: "wrong_role" };

  return {
    kind: "consent",
    clientName: client.name?.trim() || "Claude",
    redirectUri,
    state: params.get("state") ?? "",
    codeChallenge,
    scope: ADMIN_SCOPE,
  };
}
