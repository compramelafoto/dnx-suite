"use server";

import { notFound, redirect } from "next/navigation";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isMcpEnabled } from "@/lib/mcp-oauth/config";
import { AUTHORIZE_PATH, buildClientRedirect, decideAuthorize } from "@/lib/mcp-oauth/authorize";
import { createOAuthService } from "@/lib/mcp-oauth/service";
import { createPrismaOAuthStore } from "@/lib/mcp-oauth/store";
import { grantedScope, isOAuthError } from "@/lib/mcp-oauth/types";

/**
 * Permitir / Cancelar. No confía en nada del formulario salvo la query original:
 * la vuelve a validar con el usuario de la sesión actual y sólo actúa si la
 * decisión sigue siendo «consent».
 */
export async function resolverAutorizacion(formData: FormData): Promise<void> {
  if (!isMcpEnabled()) notFound();

  const query = String(formData.get("query") ?? "");
  const choice = String(formData.get("choice") ?? "");
  const params = new URLSearchParams(query);

  const store = createPrismaOAuthStore(prisma);
  const user = await getAuthUser();
  const client = await store.getClient(params.get("client_id")?.trim() ?? "");
  const decision = decideAuthorize(params, user, client);

  if (decision.kind !== "consent" || !user) {
    redirect(`${AUTHORIZE_PATH}?${params.toString()}`);
  }

  if (choice !== "allow") {
    redirect(buildClientRedirect(decision.redirectUri, { error: "access_denied" }, decision.state));
  }

  const service = createOAuthService(store, () => new Date());
  const code = await service.issueCode({
    clientId: client!.id,
    userId: user.id,
    redirectUri: decision.redirectUri,
    codeChallenge: decision.codeChallenge,
    // Lo que pidió el cliente no alcanza: escribir sólo si el fotógrafo tildó la opción en esta pantalla.
    scope: grantedScope(formData.get("escritura") === "1"),
  });
  if (isOAuthError(code)) {
    // No se redirige al cliente: se vuelve a la pantalla con un aviso.
    const back = new URLSearchParams(params);
    back.set("aviso", "error");
    redirect(`${AUTHORIZE_PATH}?${back.toString()}`);
  }

  redirect(buildClientRedirect(decision.redirectUri, { code }, decision.state));
}
