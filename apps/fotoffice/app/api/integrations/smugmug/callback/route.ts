import { NextResponse, type NextRequest } from "next/server";
import { sanitizeError } from "@/lib/payments/connect/log";
import { consumeOAuthState } from "@/lib/integrations/oauth-state";
import { SMUGMUG_INTEGRATION_KEY } from "@/lib/integrations/registry";
import { leerCredencialesDeLaApp } from "@/lib/integrations/smugmug/credenciales-app";
import { pedirTokenDefinitivo } from "@/lib/integrations/smugmug/baile";
import { cuentaConectada } from "@/lib/integrations/smugmug/cuenta";
import { guardarCuentaDeSmugmug } from "@/lib/integrations/smugmug/credentials";
import {
  GALLETA_DEL_TRANSITO,
  RUTA_DE_LA_GALLETA,
  leerSecretoTemporal,
} from "@/lib/integrations/smugmug/transito";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PANTALLA = "/workspace/configuracion/integraciones";

/**
 * Recibe la vuelta de SmugMug, cambia el token temporal por el definitivo y lo guarda cifrado.
 *
 * El token definitivo **no vence**: no hay refresco como en Google. Por eso el único camino para
 * cortar el permiso es desconectar desde la pantalla, o revocarlo desde la cuenta de SmugMug.
 *
 * Ningún camino de este archivo escribe el token, el secreto ni el verificador: ni en un registro,
 * ni en la dirección de vuelta, ni en un mensaje visible.
 */
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const origin = url.origin;
  const volver = (params: string) => {
    const r = NextResponse.redirect(`${origin}${PANTALLA}?${params}&de=smugmug`);
    // La galleta del tránsito ya no sirve, salga bien o mal.
    r.cookies.set({ name: GALLETA_DEL_TRANSITO, value: "", path: RUTA_DE_LA_GALLETA, maxAge: 0 });
    return r;
  };

  const token = url.searchParams.get("oauth_token");
  const verifier = url.searchParams.get("oauth_verifier");
  // SmugMug vuelve sin verificador cuando la persona aprieta «Cancelar» en su pantalla.
  if (!token || !verifier) return volver("error=cancelado");

  const transito = await consumeOAuthState(token);
  if (!transito || transito.integrationKey !== SMUGMUG_INTEGRATION_KEY) {
    return volver("error=estado_vencido");
  }

  const tokenSecret = leerSecretoTemporal(req.cookies.get(GALLETA_DEL_TRANSITO)?.value);
  if (!tokenSecret) return volver("error=estado_vencido");

  const app = leerCredencialesDeLaApp();
  if (!app) return volver("error=falta_configuracion");

  try {
    const definitivo = await pedirTokenDefinitivo({
      consumerKey: app.consumerKey,
      consumerSecret: app.consumerSecret,
      token,
      tokenSecret,
      verifier,
    });
    if (!definitivo.ok) {
      return volver(
        definitivo.motivo === "SIN_PERMISO" ? "error=permisos_incompletos" : "error=no_se_pudo_conectar",
      );
    }

    // Se pregunta quién es antes de guardar: sin el apodo no se puede armar ninguna ruta, así que
    // una credencial sin él se vería conectada y fallaría en el primer álbum.
    const cuenta = await cuentaConectada({
      consumerKey: app.consumerKey,
      consumerSecret: app.consumerSecret,
      token: definitivo.token,
      tokenSecret: definitivo.tokenSecret,
    });
    if (!cuenta.ok) return volver("error=no_se_pudo_conectar");

    await guardarCuentaDeSmugmug({
      workspaceId: transito.workspaceId,
      userId: transito.userId,
      nickName: cuenta.cuenta.nickName,
      token: definitivo.token,
      tokenSecret: definitivo.tokenSecret,
    });

    return volver(`ok=conectado&integracion=${encodeURIComponent(SMUGMUG_INTEGRATION_KEY)}`);
  } catch (error) {
    console.error("[fotoffice][integraciones] falló la conexión con SmugMug", {
      workspaceId: transito.workspaceId,
      detalle: sanitizeError(error),
    });
    return volver("error=no_se_pudo_conectar");
  }
}
