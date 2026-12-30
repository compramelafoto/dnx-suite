import "server-only";
import { prisma } from "@repo/db";
import { resolverAcceso } from "@/lib/access/acceso";
import { puede } from "@/lib/access/policy";
import { etiquetaDeUsuario } from "@/lib/listado/acceso";
import { isModuleEnabledForWorkspace } from "@/lib/modules/gating";
import type { CtxBandeja } from "./acceso";
import { BANDEJA_MODULE_KEY } from "./constantes";

/** El contexto de la Bandeja de una cuenta fuera de una sesión (Telegram, conector): su rol y su acceso reales, con Gestionar. */
export async function ctxDeUsuario(workspaceId: string, userId: number): Promise<CtxBandeja | null> {
  const [user, encendido] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true } }),
    isModuleEnabledForWorkspace(workspaceId, BANDEJA_MODULE_KEY),
  ]);
  if (!user || !encendido) return null;
  const acceso = await resolverAcceso(userId, workspaceId);
  if (!puede(acceso, "operar", BANDEJA_MODULE_KEY)) return null;
  return { workspaceId, userId, userLabel: etiquetaDeUsuario(user), role: acceso.role, acceso } as CtxBandeja;
}
