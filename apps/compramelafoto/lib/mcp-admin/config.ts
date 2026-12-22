import { MCP_CORS_HEADERS, mcpIssuer, mcpNotFound } from "@/lib/mcp-oauth/config";

/** Único alcance del conector de administración (consultar el panel y hacer cambios puntuales). */
export const ADMIN_SCOPE = "clf.admin";

/** El conector de admin sólo funciona con CLF_ADMIN_MCP_ENABLED="1". */
export function isAdminMcpEnabled(): boolean {
  return process.env.CLF_ADMIN_MCP_ENABLED === "1";
}

/** Ids habilitados (CLF_ADMIN_MCP_USER_IDS, separados por coma). Vacía = no entra nadie. */
export function adminUserIds(): ReadonlySet<number> {
  return new Set(
    (process.env.CLF_ADMIN_MCP_USER_IDS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => /^\d+$/.test(s))
      .map(Number),
  );
}

/**
 * La única regla de acceso: rol de administrador Y estar en la lista. Se consulta en cada pedido.
 * No mira el bloqueo: quien carga el usuario tiene que devolver null si está bloqueado.
 */
export function puedeUsarAdmin(u: { id: number; role: unknown } | null): boolean {
  if (!u) return false;
  const role = String(u.role);
  return (role === "ADMIN" || role === "SUPER_ADMIN") && adminUserIds().has(u.id);
}

/** El emisor tiene ruta propia: por eso los `.well-known` llevan `/api/mcp-admin` al final (RFC 8414). */
export function adminIssuer(): string {
  return `${mcpIssuer()}/api/mcp-admin`;
}

export function adminAuthorizationServerMetadata() {
  const issuer = adminIssuer();
  return {
    issuer,
    authorization_endpoint: `${mcpIssuer()}/conectar/claude-admin`,
    token_endpoint: `${issuer}/oauth/token`,
    registration_endpoint: `${issuer}/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [ADMIN_SCOPE],
  };
}

export function adminProtectedResourceMetadata() {
  const issuer = adminIssuer();
  return { resource: issuer, authorization_servers: [issuer], scopes_supported: [ADMIN_SCOPE] };
}

/** Como `mcpPreflight`, pero mirando el interruptor de este conector. */
export function adminPreflight(): Response {
  return isAdminMcpEnabled() ? new Response(null, { status: 204, headers: MCP_CORS_HEADERS }) : mcpNotFound();
}
