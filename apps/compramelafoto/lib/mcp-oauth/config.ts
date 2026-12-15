import { MCP_SUPPORTED_SCOPES } from "./types";

/** URL pública de la app, sin barra final. */
export function mcpIssuer(): string {
  const raw =
    process.env.APP_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    "https://www.compramelafoto.com";
  return raw.replace(/\/+$/, "");
}

/** El conector sólo funciona con CLF_MCP_ENABLED="1". */
export function isMcpEnabled(): boolean {
  return process.env.CLF_MCP_ENABLED === "1";
}

export function authorizationServerMetadata() {
  const issuer = mcpIssuer();
  return {
    issuer,
    authorization_endpoint: `${issuer}/conectar/claude`,
    token_endpoint: `${issuer}/api/mcp/oauth/token`,
    registration_endpoint: `${issuer}/api/mcp/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [...MCP_SUPPORTED_SCOPES],
  };
}

export function protectedResourceMetadata() {
  const issuer = mcpIssuer();
  return {
    resource: `${issuer}/api/mcp`,
    authorization_servers: [issuer],
    scopes_supported: [...MCP_SUPPORTED_SCOPES],
  };
}

/** CORS abierto: Claude llama a estos endpoints desde su servidor y sus clientes. */
export const MCP_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, MCP-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

export function mcpJson(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return Response.json(body, {
    status,
    headers: { ...MCP_CORS_HEADERS, "Cache-Control": "no-store", ...extra },
  });
}

export function mcpNotFound(): Response {
  return new Response("Not found", { status: 404 });
}

export function mcpPreflight(): Response {
  return isMcpEnabled()
    ? new Response(null, { status: 204, headers: MCP_CORS_HEADERS })
    : mcpNotFound();
}
