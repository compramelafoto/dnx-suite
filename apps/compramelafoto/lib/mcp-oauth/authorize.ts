import type { AuthUser } from "@/lib/auth";
import { parseScopes } from "./types";

export const AUTHORIZE_PATH = "/conectar/claude";

export type AuthorizeDecision =
  | { kind: "invalid"; message: string }
  | { kind: "login"; loginUrl: string }
  | { kind: "wrong_role" }
  | {
      kind: "consent";
      clientName: string;
      redirectUri: string;
      /** Vacío si el cliente no mandó `state`. */
      state: string;
      codeChallenge: string;
      scope: string;
    };

const ALLOWED_ROLES = new Set(["PHOTOGRAPHER", "LAB_PHOTOGRAPHER"]);

function invalid(message: string): AuthorizeDecision {
  return { kind: "invalid", message };
}

/**
 * Decide qué mostrar en la pantalla de autorización. Es pura: no toca la base
 * ni redirige. `client` es el cliente registrado (o null si no existe).
 */
export function decideAuthorize(
  params: URLSearchParams,
  user: Pick<AuthUser, "role"> | null,
  client: { name?: string; redirectUris: string[] } | null,
): AuthorizeDecision {
  if (!client) return invalid("El cliente que pidió la conexión no está registrado.");

  const redirectUri = params.get("redirect_uri")?.trim() ?? "";
  if (!redirectUri || !client.redirectUris.includes(redirectUri)) {
    return invalid("La dirección de regreso no coincide con la registrada.");
  }
  if (params.get("response_type") !== "code") {
    return invalid("Tipo de respuesta no soportado.");
  }
  if (params.get("code_challenge_method") !== "S256") {
    return invalid("Falta la protección PKCE (S256).");
  }
  const codeChallenge = params.get("code_challenge")?.trim() ?? "";
  if (!codeChallenge) return invalid("Falta la protección PKCE (code_challenge).");

  const scopes = parseScopes(params.get("scope"));
  if (!scopes) return invalid("Alcance no soportado.");
  const scope = scopes.join(" ");

  if (!user) {
    const back = `${AUTHORIZE_PATH}?${params.toString()}`;
    return { kind: "login", loginUrl: `/login?redirect=${encodeURIComponent(back)}` };
  }
  if (!ALLOWED_ROLES.has(String(user.role))) return { kind: "wrong_role" };

  return {
    kind: "consent",
    clientName: client.name?.trim() || "Claude",
    redirectUri,
    state: params.get("state") ?? "",
    codeChallenge,
    scope,
  };
}

/** Link de alta de fotógrafo que, al terminar, vuelve a esta misma pantalla. */
export function buildSignupUrl(params: URLSearchParams): string {
  const qs = new URLSearchParams({
    tipo: "PHOTOGRAPHER",
    origen: "claude",
    redirect: `${AUTHORIZE_PATH}?${params.toString()}`,
  });
  return `/registro?${qs.toString()}`;
}

export function signupSourceFromOrigen(origen: string | null): "claude_connector" | null {
  return origen === "claude" ? "claude_connector" : null;
}

/** Arma la redirección al cliente con `code`/`error` y `state` (si lo hubo), conservando su query. */
export function buildClientRedirect(
  redirectUri: string,
  result: { code: string } | { error: string },
  state: string,
): string {
  const url = new URL(redirectUri);
  if ("code" in result) url.searchParams.set("code", result.code);
  else url.searchParams.set("error", result.error);
  if (state) url.searchParams.set("state", state);
  return url.toString();
}

/** ¿La dirección de regreso es de Claude (claude.ai, claude.com o un subdominio)? */
export function isClaudeRedirectHost(uri: string): boolean {
  let host: string;
  try {
    const u = new URL(uri);
    if (u.protocol !== "https:") return false;
    host = u.hostname.toLowerCase();
  } catch {
    return false;
  }
  return ["claude.ai", "claude.com"].some((d) => host === d || host.endsWith(`.${d}`));
}
