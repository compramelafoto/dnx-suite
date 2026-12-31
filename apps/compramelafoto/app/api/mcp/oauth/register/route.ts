import { prisma } from "@/lib/prisma";
import { isMcpEnabled, mcpJson, mcpNotFound, mcpPreflight } from "@/lib/mcp-oauth/config";
import { createOAuthService } from "@/lib/mcp-oauth/service";
import { createPrismaOAuthStore } from "@/lib/mcp-oauth/store";
import { isOAuthError } from "@/lib/mcp-oauth/types";

export const dynamic = "force-dynamic";

/** Registro dinámico de clientes (RFC 7591). */
export async function POST(request: Request) {
  if (!isMcpEnabled()) return mcpNotFound();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return mcpJson({ error: "invalid_request", error_description: "El cuerpo debe ser JSON." }, 400);
  }
  const data = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;

  const service = createOAuthService(createPrismaOAuthStore(prisma), () => new Date());
  const result = await service.registerClient({
    client_name: typeof data.client_name === "string" ? data.client_name : undefined,
    redirect_uris: data.redirect_uris as string[],
  });
  if (isOAuthError(result)) return mcpJson(result, 400);

  return mcpJson(
    {
      ...result,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
    201,
  );
}

export async function OPTIONS() {
  return mcpPreflight();
}
