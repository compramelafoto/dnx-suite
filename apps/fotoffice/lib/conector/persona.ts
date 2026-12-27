import "server-only";
import { prisma } from "@repo/db";
import { esDuenoOAdministrador } from "@/lib/mi-dia/acceso";

/** Quién usa el conector. El espacio sale de la configuración del vigía, nunca de Claude. */
export type PersonaConector = { userId: number; workspaceId: string; cuentasPropias: number[] };

/**
 * La única regla de acceso: estar en `cuentasPropias` Y ser dueño o administrador del espacio. Se
 * relee en cada pedido: sacar a alguien de la lista, bajarle el rol o bloquearlo corta el acceso.
 */
export async function cargarPersona(userId: number): Promise<PersonaConector | null> {
  const [user, espacios] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { id: true, isBlocked: true } }),
    prisma.fotofficeVigiaAjustes.findMany({ where: { cuentasPropias: { has: userId } }, orderBy: { workspaceId: "asc" }, select: { workspaceId: true, cuentasPropias: true } }),
  ]);
  if (!user || user.isBlocked) return null;
  for (const e of espacios) {
    const m = await prisma.workspaceMembership.findFirst({ where: { workspaceId: e.workspaceId, userId }, select: { role: true } });
    if (m && esDuenoOAdministrador(m.role)) return { userId, workspaceId: e.workspaceId, cuentasPropias: e.cuentasPropias };
  }
  return null;
}
