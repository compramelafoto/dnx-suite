"use server";

import { notFound, redirect } from "next/navigation";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ADMIN_AUTHORIZE_PATH, decideAdminAuthorize } from "@/lib/mcp-admin/authorize";
import { isAdminMcpEnabled } from "@/lib/mcp-admin/config";
import { createAdminOAuthService } from "@/lib/mcp-admin/oauth";
import { buildClientRedirect } from "@/lib/mcp-oauth/authorize";
import { createPrismaOAuthStore } from "@/lib/mcp-oauth/store";
import { isOAuthError } from "@/lib/mcp-oauth/types";

/**
 * Permitir / Cancelar. No confía en nada del formulario salvo la query original:
 * la vuelve a validar con el usuario de la sesión actual y sólo actúa si la
 * decisión sigue siendo «consent».
 */
export async function resolverAutorizacionAdmin(formData: FormData): Promise<void> {
  if (!isAdminMcpEnabled()) notFound();

  const query = String(formData.get("query") ?? "");
  const choice = String(formData.get("choice") ?? "");
  const params = new URLSearchParams(query);

  const store = createPrismaOAuthStore(prisma);
  const user = await getAuthUser();
  const client = await store.getClient(params.get("client_id")?.trim() ?? "");
  const decision = decideAdminAuthorize(params, user, client);

  if (decision.kind !== "consent" || !user) {
    redirect(`${ADMIN_AUTHORIZE_PATH}?${params.toString()}`);
  }

  if (choice !== "allow") {
    redirect(buildClientRedirect(decision.redirectUri, { error: "access_denied" }, decision.state));
  }

  const service = createAdminOAuthService(store, () => new Date());
  const code = await service.issueCode({
    clientId: client!.id,
    userId: user.id,
    redirectUri: decision.redirectUri,
    codeChallenge: decision.codeChallenge,
  });
  if (isOAuthError(code)) {
    // No se redirige al cliente: se vuelve a la pantalla con un aviso.
    const back = new URLSearchParams(params);
    back.set("aviso", "error");
    redirect(`${ADMIN_AUTHORIZE_PATH}?${back.toString()}`);
  }

  redirect(buildClientRedirect(decision.redirectUri, { code }, decision.state));
}
