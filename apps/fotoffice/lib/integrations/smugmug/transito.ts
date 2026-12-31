import "server-only";
import {
  decryptIntegrationSecret,
  encryptIntegrationSecret,
  requireIntegrationsMasterKey,
} from "../vault";

/**
 * El secreto del token temporal, entre que se manda al administrador a SmugMug y que vuelve.
 *
 * **Por qué en una galleta y no en la base.** OAuth 1.0a necesita, en el tercer paso, el secreto
 * del token temporal del primero. Guardarlo en `WorkspaceIntegrationOAuthState` pedía una columna
 * nueva en una tabla que comparten las cinco bases, y en este esquema agregar una columna a una
 * tabla existente es justamente lo que se evita (ver el comentario de `WorkspaceVocabulary`).
 *
 * La galleta es `httpOnly`, `secure`, dura diez minutos y vive sólo en la ruta de SmugMug. Encima
 * va **cifrada con el mismo baúl que las credenciales**: si alguna vez termina en un registro, no
 * sirve para nada. A quién pertenece el ida y vuelta no lo dice la galleta sino la fila de estado,
 * que se busca por el token temporal.
 *
 * Si la galleta no está —otro navegador, diez minutos de más, el modo incógnito cerrado— la
 * conexión no se completa y la pantalla pide empezar de nuevo. No hay camino que la saltee.
 */

export const GALLETA_DEL_TRANSITO = "fo_smugmug_transito";
export const RUTA_DE_LA_GALLETA = "/api/integrations/smugmug";
export const MINUTOS_DEL_TRANSITO = 10;

/** Cifra el secreto del token temporal para poder guardarlo en la galleta. */
export function guardarSecretoTemporal(tokenSecret: string): string {
  const blob = encryptIntegrationSecret(tokenSecret, requireIntegrationsMasterKey());
  return Buffer.from(JSON.stringify(blob), "utf8").toString("base64url");
}

/** Lo devuelve en claro, o `null` si la galleta no está o no se puede descifrar. */
export function leerSecretoTemporal(valor: string | undefined | null): string | null {
  if (!valor) return null;
  try {
    const blob = JSON.parse(Buffer.from(valor, "base64url").toString("utf8")) as {
      ciphertext: string;
      nonce: string;
      authTag: string;
      keyVersion: string;
    };
    return decryptIntegrationSecret(blob, requireIntegrationsMasterKey());
  } catch {
    return null;
  }
}
