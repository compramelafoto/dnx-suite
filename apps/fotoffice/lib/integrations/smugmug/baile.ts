/**
 * El baile de conexión de OAuth 1.0a con SmugMug: token temporal → autorizar → token definitivo.
 *
 * **Los tokens de SmugMug no vencen.** No hay refresco como en Google: una vez conectada la
 * cuenta, queda conectada hasta que alguien la desconecte de un lado o del otro.
 *
 * Los tres pasos van contra `secure.smugmug.com/services/oauth/1.0a/…`, y los dos que hablan con
 * el servidor devuelven la respuesta **como formulario**, no como JSON.
 *
 * La red entra por `deps.fetch`, así que todo esto se prueba sin clave y sin salir a internet.
 * Módulo PURO en lo que importa: no toca la base ni la sesión.
 */
import { encabezadoDeFirma } from "./firma";

export const URL_TOKEN_TEMPORAL =
  "https://secure.smugmug.com/services/oauth/1.0a/getRequestToken";
export const URL_AUTORIZAR = "https://secure.smugmug.com/services/oauth/1.0a/authorize";
export const URL_TOKEN_DEFINITIVO =
  "https://secure.smugmug.com/services/oauth/1.0a/getAccessToken";

export type MotivoDelBaile =
  /** La clave de la aplicación no sirve, o el verificador venció. */
  | "SIN_PERMISO"
  /** SmugMug contestó algo que no tiene token adentro. */
  | "RESPUESTA_RARA"
  /** SmugMug no contestó. */
  | "SIN_CONEXION";

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;
export type DepsDelBaile = { fetch?: FetchLike };

export type ParDeTokens = { token: string; tokenSecret: string };
export type ResultadoDelBaile =
  | ({ ok: true } & ParDeTokens)
  | { ok: false; motivo: MotivoDelBaile };

function leerTokens(cuerpo: string): ParDeTokens | null {
  const p = new URLSearchParams(cuerpo);
  const token = p.get("oauth_token")?.trim();
  const tokenSecret = p.get("oauth_token_secret")?.trim();
  return token && tokenSecret ? { token, tokenSecret } : null;
}

async function pedir(
  url: string,
  authorization: string,
  deps: DepsDelBaile,
): Promise<ResultadoDelBaile> {
  const traer = deps.fetch ?? fetch;
  try {
    const r = await traer(url, {
      method: "GET",
      headers: { Authorization: authorization, Accept: "application/x-www-form-urlencoded" },
    });
    if (!r.ok) return { ok: false, motivo: r.status === 401 || r.status === 403 ? "SIN_PERMISO" : "SIN_CONEXION" };
    const tokens = leerTokens(await r.text());
    return tokens ? { ok: true, ...tokens } : { ok: false, motivo: "RESPUESTA_RARA" };
  } catch {
    return { ok: false, motivo: "SIN_CONEXION" };
  }
}

/** Paso 1: el token temporal, con el `oauth_callback` adentro de la firma. */
export async function pedirTokenTemporal(
  entrada: { consumerKey: string; consumerSecret: string; callback: string },
  deps: DepsDelBaile = {},
): Promise<ResultadoDelBaile> {
  return pedir(
    URL_TOKEN_TEMPORAL,
    encabezadoDeFirma({
      metodo: "GET",
      url: URL_TOKEN_TEMPORAL,
      consumerKey: entrada.consumerKey,
      consumerSecret: entrada.consumerSecret,
      callback: entrada.callback,
    }),
    deps,
  );
}

/**
 * Paso 2: a dónde mandar al administrador.
 *
 * `Access=Full` y `Permissions=Modify` no son «scopes» de OAuth: son parámetros propios de
 * SmugMug. `Modify` hace falta para reemplazar imágenes; con `Add` sólo se podrían agregar.
 */
export function urlParaAutorizar(tokenTemporal: string): string {
  const url = new URL(URL_AUTORIZAR);
  url.searchParams.set("oauth_token", tokenTemporal);
  url.searchParams.set("Access", "Full");
  url.searchParams.set("Permissions", "Modify");
  return url.toString();
}

/** Paso 3: cambiar el token temporal + verificador por el definitivo, que no vence. */
export async function pedirTokenDefinitivo(
  entrada: {
    consumerKey: string;
    consumerSecret: string;
    token: string;
    tokenSecret: string;
    verifier: string;
  },
  deps: DepsDelBaile = {},
): Promise<ResultadoDelBaile> {
  return pedir(
    URL_TOKEN_DEFINITIVO,
    encabezadoDeFirma({
      metodo: "GET",
      url: URL_TOKEN_DEFINITIVO,
      consumerKey: entrada.consumerKey,
      consumerSecret: entrada.consumerSecret,
      token: entrada.token,
      tokenSecret: entrada.tokenSecret,
      verifier: entrada.verifier,
    }),
    deps,
  );
}
