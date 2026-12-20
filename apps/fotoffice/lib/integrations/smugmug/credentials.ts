import "server-only";
import { SMUGMUG_INTEGRATION_KEY } from "../registry";
import {
  deleteIntegration,
  getIntegrationSummary,
  markIntegrationNeedsReconsent,
  readRefreshToken,
  saveIntegration,
} from "../store";
import { leerCredencialesDeLaApp } from "./credenciales-app";
import type { CredencialDeSmugmug } from "./api";

/**
 * La cuenta de SmugMug que conectó una institución, guardada en `WorkspaceIntegration` con el
 * mismo baúl que Google, MiCorreo y Andreani (`lib/integrations/vault.ts`), pasando siempre por
 * `lib/integrations/store.ts`, que es la única puerta a esa tabla.
 *
 * **Lo cifrado es `{ token, tokenSecret }`.** OAuth 1.0a necesita los dos para firmar, y los dos
 * son secretos. En claro quedan sólo el apodo de la cuenta —para que el dueño reconozca cuál
 * conectó— y, en `accountExternalId`, ese mismo apodo, que es con lo que se arman todas las rutas.
 *
 * **Los tokens no vencen.** No hay refresco: una cuenta conectada queda conectada hasta que
 * alguien la desconecte de un lado o del otro. Cuando SmugMug contesta que el permiso ya no vale,
 * la fila queda marcada `NEEDS_RECONSENT` y la pantalla pide reconectar.
 */

const PROVIDER = "SMUGMUG";

type SecretoGuardado = { token: string; tokenSecret: string };

/** Lo que se le muestra a quien administra. **Nunca** los tokens. */
export type ConexionDeSmugmug = {
  status: "ACTIVE" | "REVOKED" | "NEEDS_RECONSENT";
  connectedAt: Date;
  /** El apodo de la cuenta: `fotopositiva`. */
  nickName: string;
  webUri: string;
  /** `false` cuando la credencial está pero no se puede descifrar. */
  utilizable: boolean;
};

export async function guardarCuentaDeSmugmug(input: {
  workspaceId: string;
  userId: number | null;
  nickName: string;
  token: string;
  tokenSecret: string;
}): Promise<void> {
  const secreto: SecretoGuardado = { token: input.token, tokenSecret: input.tokenSecret };
  await saveIntegration({
    workspaceId: input.workspaceId,
    integrationKey: SMUGMUG_INTEGRATION_KEY,
    provider: PROVIDER,
    // No hay correo en SmugMug: el apodo es cómo la reconoce quien la conectó.
    accountEmail: input.nickName,
    accountExternalId: input.nickName,
    // Lo que SmugMug llama permisos no son scopes, pero se guarda qué se pidió al autorizar.
    grantedScopes: ["Access=Full", "Permissions=Modify"],
    refreshToken: JSON.stringify(secreto),
    connectedByUserId: input.userId,
  });
}

function leerSecreto(texto: string): SecretoGuardado | null {
  try {
    const s = JSON.parse(texto) as Partial<SecretoGuardado>;
    const token = typeof s.token === "string" ? s.token.trim() : "";
    const tokenSecret = typeof s.tokenSecret === "string" ? s.tokenSecret.trim() : "";
    return token && tokenSecret ? { token, tokenSecret } : null;
  } catch {
    return null;
  }
}

export type CuentaUsable = {
  credencial: CredencialDeSmugmug;
  nickName: string;
};

/**
 * La credencial completa para firmar, o `null` si no hay SmugMug usable: la institución no
 * conectó, hay que reconectar, falta la clave de la aplicación o el secreto no se puede
 * descifrar. **Nunca lanza por eso**: quien llama decide qué mostrar cuando no hay cuenta.
 */
export async function cargarCuentaDeSmugmug(workspaceId: string): Promise<CuentaUsable | null> {
  const app = leerCredencialesDeLaApp();
  if (!app) return null;

  const resumen = await getIntegrationSummary(workspaceId, SMUGMUG_INTEGRATION_KEY);
  if (!resumen || resumen.status !== "ACTIVE") return null;

  const texto = await readRefreshToken(workspaceId, SMUGMUG_INTEGRATION_KEY).catch(() => null);
  const secreto = texto ? leerSecreto(texto) : null;
  if (!secreto) return null;

  return {
    nickName: resumen.accountEmail,
    credencial: {
      consumerKey: app.consumerKey,
      consumerSecret: app.consumerSecret,
      token: secreto.token,
      tokenSecret: secreto.tokenSecret,
    },
  };
}

/** Para la pantalla de Integraciones. `null` si la institución nunca conectó SmugMug. */
export async function describirConexionDeSmugmug(
  workspaceId: string,
): Promise<ConexionDeSmugmug | null> {
  const resumen = await getIntegrationSummary(workspaceId, SMUGMUG_INTEGRATION_KEY);
  if (!resumen) return null;

  const texto = await readRefreshToken(workspaceId, SMUGMUG_INTEGRATION_KEY).catch(() => null);
  const nickName = resumen.accountEmail;
  return {
    status: resumen.status,
    connectedAt: resumen.connectedAt,
    nickName,
    webUri: `https://${nickName}.smugmug.com`,
    utilizable: texto !== null && leerSecreto(texto) !== null,
  };
}

/**
 * El permiso dejó de valer (SmugMug contestó 401). No se borra la fila: quien administra tiene
 * que ver que la conexión existía y que hay que rehacerla.
 */
export async function marcarSmugmugParaReconectar(workspaceId: string): Promise<void> {
  await markIntegrationNeedsReconsent(workspaceId, SMUGMUG_INTEGRATION_KEY).catch(() => undefined);
}

/**
 * Borra la credencial.
 *
 * No hay nada que revocar del lado de SmugMug: su API no tiene un punto de revocación como el de
 * Google. Quien quiera cortar el permiso desde allá lo hace en la configuración de su cuenta, y
 * la pantalla lo dice.
 */
export async function borrarCuentaDeSmugmug(workspaceId: string): Promise<void> {
  await deleteIntegration(workspaceId, SMUGMUG_INTEGRATION_KEY);
}
