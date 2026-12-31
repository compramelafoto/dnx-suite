/**
 * Direcciones e interruptor del conector de FOTOFFICE para Claude (diseño 2026-12-27 §7). Se adapta
 * de `apps/compramelafoto/lib/mcp-admin`, que es otra aplicación y otra base.
 */
import { appUrl } from "@/lib/app-url";

export const ALCANCE = "fotoffice.estudio";
export const RUTA_AUTORIZAR = "/conectar/claude";

/** Sólo funciona con FOTOFFICE_MCP_ENABLED="1" y con la dirección pública configurada. */
export function conectorEncendido(): boolean {
  return process.env.FOTOFFICE_MCP_ENABLED === "1" && appUrl() !== "";
}

/** El emisor tiene ruta propia: por eso los `.well-known` llevan `/api/mcp` al final (RFC 8414). */
export const emisor = () => `${appUrl()}/api/mcp`;

export function metadatosDeAutorizacion() {
  return {
    issuer: emisor(),
    authorization_endpoint: `${appUrl()}${RUTA_AUTORIZAR}`,
    token_endpoint: `${emisor()}/oauth/token`,
    registration_endpoint: `${emisor()}/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [ALCANCE],
  };
}

export function metadatosDelRecurso() {
  return { resource: emisor(), authorization_servers: [emisor()], scopes_supported: [ALCANCE] };
}

/** CORS abierto: Claude llama desde su servidor y sus clientes. La protección es el token. */
export const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, MCP-Protocol-Version, Mcp-Session-Id",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
  "Access-Control-Max-Age": "86400",
};

export const json = (cuerpo: unknown, status = 200): Response => Response.json(cuerpo, { status, headers: { ...CORS, "Cache-Control": "no-store" } });
export const noExiste = (): Response => new Response("Not found", { status: 404 });
export const preflight = (): Response => (conectorEncendido() ? new Response(null, { status: 204, headers: CORS }) : noExiste());
