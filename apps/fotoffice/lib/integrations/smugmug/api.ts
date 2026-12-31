/**
 * Hablarle a la API v2 de SmugMug **con la cuenta conectada**, leyendo y escribiendo.
 *
 * Es el hermano autenticado de `lib/smugmug/cliente.ts`, que sólo lee lo público con la clave de
 * API. Los dos conviven a propósito: las galerías que ya se muestran en producción salen del
 * primero y no tienen por qué dejar de andar si una institución no conectó su cuenta.
 *
 * **La firma va en el encabezado `Authorization` y nunca en la dirección.** Eso lo garantiza
 * `encabezadoDeFirma`, que devuelve una cadena y no parámetros sueltos (ver `firma.ts`).
 *
 * **Los nombres de los campos de las respuestas salen de la documentación de la API v2, no de
 * una llamada real:** la clave de la aplicación vive sólo en Vercel y estas sesiones no pueden
 * leerla. Por eso ninguna pantalla toca la respuesta cruda: el mapeo vive en `cuenta.ts` y en
 * `albumes.ts`, y si un nombre no coincide se corrige ahí y en sus pruebas, y nada más se entera.
 */
import { encabezadoDeFirma, type MetodoFirmado } from "./firma";

export const BASE_API = "https://api.smugmug.com/api/v2";

export type MotivoDeApi =
  /** No existe, o ya se borró. */
  | "NO_EXISTE"
  /** La cuenta conectada no alcanza, o la credencial dejó de valer. */
  | "SIN_PERMISO"
  /** SmugMug entendió el pedido y lo rechazó (nombre repetido, datos que no acepta). */
  | "RECHAZADO"
  /** Contestó algo que no se puede leer. */
  | "RESPUESTA_RARA"
  /** No contestó. */
  | "SIN_CONEXION";

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** La credencial completa: la de la aplicación (de DNX) más la de la cuenta (de la institución). */
export type CredencialDeSmugmug = {
  consumerKey: string;
  consumerSecret: string;
  token: string;
  tokenSecret: string;
};

export type DepsDeApi = {
  fetch?: FetchLike;
  /** Sólo para las pruebas: fija el nonce y la hora para poder comparar dos firmas. */
  nonce?: string;
  timestamp?: string;
};

export type RespuestaDeApi<T> =
  | { ok: true; cuerpo: T }
  | { ok: false; motivo: MotivoDeApi; detalle: string | null };

function motivoDelEstado(estado: number): MotivoDeApi {
  if (estado === 404) return "NO_EXISTE";
  if (estado === 401 || estado === 403) return "SIN_PERMISO";
  // 400 y 409 son «te entendí y no»: nombre repetido, carpeta que no acepta álbumes, datos malos.
  if (estado >= 400 && estado < 500) return "RECHAZADO";
  return "SIN_CONEXION";
}

/**
 * Qué dijo SmugMug, para el registro del servidor. **Nunca va a una pantalla tal cual**: el
 * texto de SmugMug está en inglés y habla de sus propios campos.
 */
async function detalleDelError(r: Response): Promise<string | null> {
  try {
    const cuerpo = (await r.json()) as { Message?: unknown };
    return typeof cuerpo.Message === "string" ? cuerpo.Message : null;
  } catch {
    return null;
  }
}

export type Llamada = {
  metodo: MetodoFirmado;
  /** Arranca después de `/api/v2`, con sus parámetros ya puestos. */
  ruta: string;
  /** Se manda como JSON. **No entra en la firma**: OAuth 1.0a sólo firma cuerpos de formulario. */
  cuerpo?: unknown;
};

export async function llamarApi<T>(
  llamada: Llamada,
  credencial: CredencialDeSmugmug,
  deps: DepsDeApi = {},
): Promise<RespuestaDeApi<T>> {
  const url = `${BASE_API}${llamada.ruta}`;
  const traer = deps.fetch ?? fetch;

  const headers: Record<string, string> = {
    Authorization: encabezadoDeFirma({
      metodo: llamada.metodo,
      url,
      consumerKey: credencial.consumerKey,
      consumerSecret: credencial.consumerSecret,
      token: credencial.token,
      tokenSecret: credencial.tokenSecret,
      ...(deps.nonce ? { nonce: deps.nonce } : {}),
      ...(deps.timestamp ? { timestamp: deps.timestamp } : {}),
    }),
    Accept: "application/json",
  };
  if (llamada.cuerpo !== undefined) headers["Content-Type"] = "application/json";

  try {
    const r = await traer(url, {
      method: llamada.metodo,
      headers,
      ...(llamada.cuerpo !== undefined ? { body: JSON.stringify(llamada.cuerpo) } : {}),
    });

    if (!r.ok) {
      return { ok: false, motivo: motivoDelEstado(r.status), detalle: await detalleDelError(r) };
    }

    // Un borrado contesta 204 sin cuerpo: eso es «salió bien», no «respuesta rara».
    if (r.status === 204) return { ok: true, cuerpo: undefined as T };

    try {
      return { ok: true, cuerpo: (await r.json()) as T };
    } catch {
      return { ok: false, motivo: "RESPUESTA_RARA", detalle: null };
    }
  } catch {
    return { ok: false, motivo: "SIN_CONEXION", detalle: null };
  }
}
