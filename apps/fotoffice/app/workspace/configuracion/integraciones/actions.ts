"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireActiveWorkspace } from "@/lib/workspace";
import { canManageWorkspaceSettings } from "@/lib/workspace-settings-access";
import { resolveWorkspaceRole } from "@/lib/workspace-role";
import { sanitizeError } from "@/lib/payments/connect/log";
import { deleteIntegration } from "@/lib/integrations/store";
import { revokeIntegrationToken } from "@/lib/integrations/google-oauth";
import { getIntegrationDefinition } from "@/lib/integrations/registry";
import { borrarCuentaDeSmugmug } from "@/lib/integrations/smugmug/credentials";

const PANTALLA = "/workspace/configuracion/integraciones";

/**
 * Desconecta una cuenta.
 *
 * Borra la credencial primero y recién después le avisa a Google. Si el aviso falla, el
 * permiso queda vivo del lado de Google pero la plataforma ya no lo tiene: es el orden
 * correcto, porque el error que importa evitar es quedarse con una credencial que el dueño
 * pidió borrar.
 *
 * Lo ya creado con esa cuenta (por ejemplo, eventos en el calendario) NO se toca.
 */
export async function disconnectIntegrationAction(formData: FormData): Promise<void> {
  const { user, workspace } = await requireActiveWorkspace();
  if (!workspace) redirect("/workspace");

  const role = await resolveWorkspaceRole(user.id, workspace.id);
  if (!canManageWorkspaceSettings(role)) redirect(`${PANTALLA}?error=sin_permiso`);

  const key = String(formData.get("integrationKey") ?? "").trim();
  const definition = getIntegrationDefinition(key);
  // Esta pantalla es la de Google: sólo desconecta cuentas de Google. Las credenciales de los
  // transportistas (Correo Argentino, Andreani) se manejan en la configuración de envíos de la
  // tienda; un formulario armado a mano no puede borrarlas desde acá.
  if (!definition || definition.provider !== "GOOGLE") {
    redirect(`${PANTALLA}?error=integracion_desconocida`);
  }

  try {
    const refreshToken = await deleteIntegration(workspace.id, key);
    // Sólo se revoca contra Google lo que es de Google (ya garantizado arriba).
    if (refreshToken) await revokeIntegrationToken(refreshToken);
  } catch (error) {
    console.error("[fotoffice][integraciones] falló la desconexión", {
      workspaceId: workspace.id,
      integrationKey: key,
      detalle: sanitizeError(error),
    });
    redirect(`${PANTALLA}?error=no_se_pudo_desconectar`);
  }

  revalidatePath(PANTALLA);
  redirect(`${PANTALLA}?ok=desconectado`);
}

/**
 * Desconecta la cuenta de SmugMug.
 *
 * Acción aparte de la de Google y no un `if` adentro de aquélla: aquélla revoca el permiso
 * contra Google con el refresh token, y la credencial de SmugMug no es un refresh token. Pasarla
 * por ese camino sería mandarle a Google un secreto que no es suyo.
 *
 * **SmugMug no tiene punto de revocación.** Se borra la credencial de acá; quien además quiera
 * cortar el permiso del otro lado lo hace desde la configuración de su cuenta de SmugMug. La
 * pantalla lo dice.
 *
 * Los álbumes que ya se crearon **no se tocan**: son de la institución.
 */
export async function desconectarSmugmugAction(): Promise<void> {
  const { user, workspace } = await requireActiveWorkspace();
  if (!workspace) redirect("/workspace");

  const role = await resolveWorkspaceRole(user.id, workspace.id);
  if (!canManageWorkspaceSettings(role)) redirect(`${PANTALLA}?error=sin_permiso&de=smugmug`);

  try {
    await borrarCuentaDeSmugmug(workspace.id);
  } catch (error) {
    console.error("[fotoffice][integraciones] falló la desconexión de SmugMug", {
      workspaceId: workspace.id,
      detalle: sanitizeError(error),
    });
    redirect(`${PANTALLA}?error=no_se_pudo_desconectar&de=smugmug`);
  }

  revalidatePath(PANTALLA);
  redirect(`${PANTALLA}?ok=desconectado&de=smugmug`);
}
