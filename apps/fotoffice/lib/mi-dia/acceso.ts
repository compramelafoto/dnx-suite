import "server-only";
import { prisma } from "@repo/db";
import { getAuthUser } from "@/lib/auth";
import { resolveActiveWorkspace } from "@/lib/workspace";
import { resolveWorkspaceRole } from "@/lib/workspace-role";
import type { CtxMiDia } from "./datos";
import { estaEncendido } from "./encendido";

/**
 * Quién mira o toca «Mi día»: sesión, espacio activo y rol. Lo usan la pantalla, sus acciones,
 * el inicio y el menú lateral.
 */

/** Dueño o administrador del espacio: ve «Cuotas para revisar» y puede tocar tareas de otros. */
export function esDuenoOAdministrador(role: string | null): boolean {
  return role === "WORKSPACE_OWNER" || role === "WORKSPACE_ADMIN";
}

/** Sesión + espacio activo + rol. Null ante cualquier falta; nunca redirige. */
export async function contextoDeMiDia(): Promise<(CtxMiDia & { role: string | null }) | null> {
  const user = await getAuthUser();
  if (!user) return null;
  const workspace = await resolveActiveWorkspace(user.id);
  if (!workspace) return null;
  const role = await resolveWorkspaceRole(user.id, workspace.id);
  return { workspaceId: workspace.id, userId: user.id, esAdmin: esDuenoOAdministrador(role), role };
}

/**
 * Si el espacio tiene «Mi día» encendido, con la misma regla que `cargarMiDia` (`estaEncendido`).
 * Ante cualquier error (por ejemplo, la tabla todavía no existe en esa base) dice que no: el menú
 * y el inicio nunca se rompen por esto.
 */
export async function miDiaEncendido(workspaceId: string): Promise<boolean> {
  try {
    const ajustes = await prisma.fotofficeMiDiaAjustes.findUnique({ where: { workspaceId }, select: { encendido: true, encendidoDesde: true } });
    return estaEncendido(ajustes);
  } catch {
    console.error("[mi-dia] no se pudo leer si «Mi día» está encendido");
    return false;
  }
}
