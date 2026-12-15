"use server";

import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/auth";
import { prisma, Role } from "@/lib/prisma";
import { isMcpEnabled } from "@/lib/mcp-oauth/config";
import { createOAuthService } from "@/lib/mcp-oauth/service";
import { createPrismaOAuthStore } from "@/lib/mcp-oauth/store";

export const CONEXIONES_PATH = "/fotografo/configuracion/conexiones";

/**
 * Desconectar. Del formulario sólo se toma el id de la conexión: el usuario sale
 * siempre de la sesión, y `revoke` no hace nada si el token es de otra persona.
 */
export async function desconectarConexion(formData: FormData): Promise<void> {
  if (!isMcpEnabled()) notFound();

  const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
  if (error || !user) redirect(`/login?next=${CONEXIONES_PATH}`);

  const tokenId = String(formData.get("tokenId") ?? "").trim();
  if (tokenId) {
    const service = createOAuthService(createPrismaOAuthStore(prisma), () => new Date());
    await service.revoke(tokenId, user.id);
  }
  revalidatePath(CONEXIONES_PATH);
}
