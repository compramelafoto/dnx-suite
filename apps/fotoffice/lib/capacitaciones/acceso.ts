import "server-only";
import { redirect } from "next/navigation";
import { getAuthUser, requireAuth } from "@/lib/auth";
import { resolveActiveWorkspace } from "@/lib/workspace";
import { isModuleEnabledForWorkspace } from "@/lib/modules/gating";
import { hasModuleLevel } from "@/lib/permissions/module-access";
import { CAPACITACIONES_MODULE_KEY } from "./constantes";

/**
 * Acceso a Capacitaciones: sesión, espacio activo, módulo encendido y al menos "ver". Lo ve
 * todo el equipo del espacio, tenga o no roles de la comisión (`lib/permissions/levels.ts`).
 */
export type CtxCapacitaciones = { workspaceId: string; userId: number };

export async function requireCapacitaciones(): Promise<CtxCapacitaciones> {
  const user = await requireAuth();
  const workspace = await resolveActiveWorkspace(user.id);
  if (!workspace) redirect("/workspace");
  if (!(await isModuleEnabledForWorkspace(workspace.id, CAPACITACIONES_MODULE_KEY))) redirect("/dashboard?module=off");
  if (!(await hasModuleLevel(user.id, workspace.id, CAPACITACIONES_MODULE_KEY, "VIEW"))) redirect("/dashboard");
  return { workspaceId: workspace.id, userId: user.id };
}

/** Para las rutas de archivos: null ante cualquier falta, sin decir el motivo. */
export async function contextoCapacitaciones(): Promise<CtxCapacitaciones | null> {
  const user = await getAuthUser();
  if (!user) return null;
  const workspace = await resolveActiveWorkspace(user.id);
  if (!workspace) return null;
  if (!(await isModuleEnabledForWorkspace(workspace.id, CAPACITACIONES_MODULE_KEY))) return null;
  if (!(await hasModuleLevel(user.id, workspace.id, CAPACITACIONES_MODULE_KEY, "VIEW"))) return null;
  return { workspaceId: workspace.id, userId: user.id };
}

/** Ver y corregir las respuestas del equipo: dueño o administrador (nivel «gestionar»). */
export async function requireCapacitacionesGestion(): Promise<CtxCapacitaciones> {
  const ctx = await requireCapacitaciones();
  if (!(await hasModuleLevel(ctx.userId, ctx.workspaceId, CAPACITACIONES_MODULE_KEY, "MANAGE"))) redirect("/capacitaciones");
  return ctx;
}

export async function puedeGestionarCapacitaciones(ctx: CtxCapacitaciones): Promise<boolean> {
  return hasModuleLevel(ctx.userId, ctx.workspaceId, CAPACITACIONES_MODULE_KEY, "MANAGE");
}
