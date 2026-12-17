/**
 * Endpoint MCP de ComprameLaFoto: autenticación con token, control de rol y un servidor MCP
 * nuevo por pedido (sin sesiones). `route.ts` sólo lo conecta con la base real.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { PrismaClient } from "@prisma/client";
import type { AuthUser } from "@/lib/auth";
import { isMcpEnabled, mcpIssuer } from "../mcp-oauth/config";
import type { OAuthService } from "../mcp-oauth/service";
import { registerBotTools, type McpBotTool, type Register } from "./escritura/puente";
import { guiaCrearAlbum } from "./escritura/guia-crear-album";
import { registerClfTools, wrapRegister } from "./register-tools";

export type McpDeps = {
  service: Pick<OAuthService, "resolveAccessToken">;
  /** Devuelve null si el usuario no existe o está bloqueado. */
  loadUser(userId: number): Promise<AuthUser | null>;
  prisma: PrismaClient;
  now?: () => Date;
  /** Herramientas de escritura (etapa 2). La ruta real pasa `catalogoEscritura()`. */
  writeTools?: McpBotTool[];
};

const ROLES_PERMITIDOS = new Set(["PHOTOGRAPHER", "LAB_PHOTOGRAPHER"]);

export const MCP_ENDPOINT_CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, MCP-Protocol-Version, Mcp-Session-Id",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
  "Access-Control-Max-Age": "86400",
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
  const meta = `resource_metadata="${mcpIssuer()}/.well-known/oauth-protected-resource"`;
  const challenge = invalidToken ? `Bearer error="invalid_token", ${meta}` : `Bearer ${meta}`;
  return plain(401, "Necesitás conectar tu cuenta de ComprameLaFoto.", { "WWW-Authenticate": challenge });
}

export function handleMcpPreflight(): Response {
  return isMcpEnabled() ? withCors(new Response(null, { status: 204 })) : new Response("Not found", { status: 404 });
}

export function handleMcpMethodNotAllowed(): Response {
  if (!isMcpEnabled()) return new Response("Not found", { status: 404 });
  return plain(405, "Método no permitido.", { Allow: "POST, OPTIONS" });
}

export function createClfMcpServer(ctx: {
  prisma: PrismaClient;
  user: AuthUser;
  now?: () => Date;
  canWrite?: boolean;
  writeTools?: McpBotTool[];
}): McpServer {
  const server = new McpServer({ name: "ComprameLaFoto", version: "2.0.0" });
  registerClfTools(server, { prisma: ctx.prisma, user: ctx.user, now: ctx.now ?? (() => new Date()) });
  if (ctx.writeTools && ctx.writeTools.length > 0) {
    const issuer = mcpIssuer();
    registerBotTools(wrapRegister(server) as unknown as Register, ctx.writeTools, {
      actor: { userId: ctx.user.id, role: String(ctx.user.role), email: ctx.user.email, name: ctx.user.name ?? null },
      canWrite: ctx.canWrite === true,
      issuer,
    });
    server.registerPrompt(
      "crear_album_guiado",
      {
        title: "Crear un álbum conversando",
        description: "Claude te hace las preguntas necesarias para crear un álbum (evento o escolar) y te recomienda cómo venderlo.",
      },
      () => ({
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `Quiero crear un álbum nuevo en ComprameLaFoto. Seguí esta guía, haceme las preguntas de a poco y recomendame cómo venderlo:\n\n${guiaCrearAlbum(issuer)}`,
            },
          },
        ],
      }),
    );
  }
  return server;
}

export async function handleMcpRequest(req: Request, deps: McpDeps): Promise<Response> {
  if (!isMcpEnabled()) return new Response("Not found", { status: 404 });

  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match) return unauthorized(header.trim() !== "");

  const resolved = await deps.service.resolveAccessToken(match[1]);
  if (!resolved) return unauthorized(true);

  const user = await deps.loadUser(resolved.userId);
  if (!user) return unauthorized(true);
  if (!ROLES_PERMITIDOS.has(String(user.role))) {
    return plain(403, "Esta cuenta no tiene acceso al conector. Es sólo para fotógrafos y laboratorios.");
  }

  const server = createClfMcpServer({
    prisma: deps.prisma,
    user,
    now: deps.now,
    canWrite: resolved.canWrite,
    writeTools: deps.writeTools,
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
