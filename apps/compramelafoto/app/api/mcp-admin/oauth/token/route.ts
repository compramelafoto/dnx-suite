import { prisma } from "@/lib/prisma";
import { adminPreflight, isAdminMcpEnabled } from "@/lib/mcp-admin/config";
import { createAdminOAuthService } from "@/lib/mcp-admin/oauth";
import { mcpJson, mcpNotFound } from "@/lib/mcp-oauth/config";
import { createPrismaOAuthStore } from "@/lib/mcp-oauth/store";
import { isOAuthError } from "@/lib/mcp-oauth/types";

export const dynamic = "force-dynamic";

function str(params: URLSearchParams, key: string): string {
  return params.get(key)?.trim() ?? "";
}

/** Intercambio de código y renovación de tokens del conector de admin (cliente público: sin secreto, con PKCE). */
export async function POST(request: Request) {
  if (!isAdminMcpEnabled()) return mcpNotFound();

  let params: URLSearchParams;
  try {
    params = new URLSearchParams(await request.text());
  } catch {
    return mcpJson({ error: "invalid_request", error_description: "Cuerpo ilegible." }, 400);
  }

  const service = createAdminOAuthService(createPrismaOAuthStore(prisma), () => new Date());
  const grantType = str(params, "grant_type");
  const clientId = str(params, "client_id");

  let result;
  if (grantType === "authorization_code") {
    const code = str(params, "code");
    const redirectUri = str(params, "redirect_uri");
    const codeVerifier = str(params, "code_verifier");
    if (!code || !clientId || !redirectUri || !codeVerifier) {
      return mcpJson(
        { error: "invalid_request", error_description: "Faltan code, client_id, redirect_uri o code_verifier." },
        400,
      );
    }
    result = await service.exchangeCode({ code, clientId, redirectUri, codeVerifier });
  } else if (grantType === "refresh_token") {
    const refreshToken = str(params, "refresh_token");
    if (!refreshToken || !clientId) {
      return mcpJson(
        { error: "invalid_request", error_description: "Faltan refresh_token o client_id." },
        400,
      );
    }
    result = await service.refresh({ refreshToken, clientId });
  } else {
    return mcpJson(
      { error: "unsupported_grant_type", error_description: "Usá authorization_code o refresh_token." },
      400,
    );
  }

  if (isOAuthError(result)) return mcpJson(result, 400);
  return mcpJson(result);
}

export async function OPTIONS() {
  return adminPreflight();
}
