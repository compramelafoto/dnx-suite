import { NextResponse } from "next/server";
import { redirect } from "next/navigation";
import { requireActiveWorkspace } from "@/lib/workspace";
import { canManageWorkspaceSettings } from "@/lib/workspace-settings-access";
import { resolveWorkspaceRole } from "@/lib/workspace-role";
import { createOAuthState } from "@/lib/integrations/oauth-state";
import { SMUGMUG_INTEGRATION_KEY } from "@/lib/integrations/registry";
import { leerCredencialesDeLaApp } from "@/lib/integrations/smugmug/credenciales-app";
import { pedirTokenTemporal, urlParaAutorizar } from "@/lib/integrations/smugmug/baile";
import {
  GALLETA_DEL_TRANSITO,
  MINUTOS_DEL_TRANSITO,
  RUTA_DE_LA_GALLETA,
  guardarSecretoTemporal,
} from "@/lib/integrations/smugmug/transito";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PANTALLA = "/workspace/configuracion/integraciones";
export const RUTA_DE_VUELTA = "/api/integrations/smugmug/callback";

function volverConError(origin: string, codigo: string) {
  return NextResponse.redirect(`${origin}${PANTALLA}?error=${codigo}&de=smugmug`);
}

/**
 * Manda al administrador a darle permiso a FotOffice sobre su cuenta de SmugMug.
 *
 * Es el primer paso del baile de OAuth 1.0a: se pide un token temporal, se guarda su secreto en
 * una galleta y se lo manda a la pantalla de SmugMug con `Access=Full` y `Permissions=Modify`.
 *
 * Nada de lo que pasa por acá —token, secreto, clave de la aplicación— se escribe en un registro
 * ni vuelve en la dirección.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const origin = url.origin;

  const { user, workspace } = await requireActiveWorkspace();
  if (!workspace) redirect("/workspace");

  const role = await resolveWorkspaceRole(user.id, workspace.id);
  if (!canManageWorkspaceSettings(role)) return volverConError(origin, "sin_permiso");

  const app = leerCredencialesDeLaApp();
  if (!app) return volverConError(origin, "falta_configuracion");

  const temporal = await pedirTokenTemporal({
    consumerKey: app.consumerKey,
    consumerSecret: app.consumerSecret,
    callback: `${origin}${RUTA_DE_VUELTA}`,
  });
  if (!temporal.ok) {
    return volverConError(
      origin,
      temporal.motivo === "SIN_PERMISO" ? "falta_configuracion" : "no_se_pudo_conectar",
    );
  }

  // El estado ES el token temporal: SmugMug no devuelve ningún valor propio nuestro, y el token
  // ya es único. La fila es la que dice a qué institución y a qué persona pertenece la vuelta.
  await createOAuthState({
    workspaceId: workspace.id,
    integrationKey: SMUGMUG_INTEGRATION_KEY,
    userId: user.id,
    redirectPath: PANTALLA,
    state: temporal.token,
  });

  const respuesta = NextResponse.redirect(urlParaAutorizar(temporal.token));
  respuesta.cookies.set({
    name: GALLETA_DEL_TRANSITO,
    value: guardarSecretoTemporal(temporal.tokenSecret),
    httpOnly: true,
    secure: origin.startsWith("https://"),
    sameSite: "lax",
    path: RUTA_DE_LA_GALLETA,
    maxAge: MINUTOS_DEL_TRANSITO * 60,
  });
  return respuesta;
}
