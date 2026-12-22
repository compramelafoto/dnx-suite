/**
 * Endpoint MCP de administración: token `clfa_`, control de acceso en cada pedido y un servidor
 * MCP nuevo por pedido (sin sesiones). `route.ts` sólo lo conecta con la base real.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { PrismaClient } from "@prisma/client";
import { mcpIssuer, mcpNotFound } from "../mcp-oauth/config";
import { MCP_ENDPOINT_CORS } from "../mcp-tools/server";
import { isAdminMcpEnabled } from "./config";
import type { Consultar } from "./consulta";
import type { AdminUser } from "./load-admin";
import type { createAdminOAuthService } from "./oauth";
import { registerAdminTools } from "./register-admin-tools";

export type AdminMcpDeps = {
  service: Pick<ReturnType<typeof createAdminOAuthService>, "resolveAccessToken">;
  /** Devuelve null si el usuario no puede usar el conector (ver `loadAdmin`). */
  loadAdmin(userId: number): Promise<AdminUser | null>;
  prisma: PrismaClient;
  now?: () => Date;
  consultar: Consultar | null;
};

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(MCP_ENDPOINT_CORS)) headers.set(k, v);
  headers.set("Cache-Control", "no-store");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

function plain(status: number, text: string, extra: Record<string, string> = {}): Response {
  return withCors(new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8", ...extra } }));
}

function unauthorized(invalidToken: boolean): Response {
  const meta = `resource_metadata="${mcpIssuer()}/.well-known/oauth-protected-resource/api/mcp-admin"`;
  const challenge = invalidToken ? `Bearer error="invalid_token", ${meta}` : `Bearer ${meta}`;
  return plain(401, "Necesitás conectar tu cuenta de administración de ComprameLaFoto.", {
    "WWW-Authenticate": challenge,
  });
}

export function handleAdminMcpPreflight(): Response {
  return isAdminMcpEnabled() ? withCors(new Response(null, { status: 204 })) : mcpNotFound();
}

export function handleAdminMcpMethodNotAllowed(): Response {
  if (!isAdminMcpEnabled()) return mcpNotFound();
  return plain(405, "Método no permitido.", { Allow: "POST, OPTIONS" });
}

export async function handleAdminMcpRequest(req: Request, deps: AdminMcpDeps): Promise<Response> {
  if (!isAdminMcpEnabled()) return mcpNotFound();

  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match) return unauthorized(header.trim() !== "");

  const resolved = await deps.service.resolveAccessToken(match[1]);
  if (!resolved) return unauthorized(true);

  // El token es bueno pero la cuenta ya no está habilitada: reconectar no lo arregla, por eso 403.
  const admin = await deps.loadAdmin(resolved.userId);
  if (!admin) return plain(403, "Esta cuenta no está habilitada para el conector de administración.");

  const server = new McpServer({ name: "ComprameLaFoto Admin", version: "1.0.0" });
  registerAdminTools(server, {
    prisma: deps.prisma,
    admin,
    tokenId: resolved.tokenId,
    now: deps.now ?? (() => new Date()),
    consultar: deps.consultar,
  });
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  try {
    await server.connect(transport);
    return withCors(await transport.handleRequest(req));
  } finally {
    await server.close().catch(() => undefined);
  }
}
