/**
 * Pedirle cosas a la API de SmugMug. Sólo lee, y sólo con la clave de API.
 *
 * **Por qué no hay OAuth acá.** La clave de API sola alcanza para leer lo que es público, y los
 * álbumes de la carpeta «Entregas» de Foto Positiva lo son (comprobado el 09/12/2026: la carpeta
 * tiene Visibility «Display on Site (Public)» y Access «Anyone»). El baile de OAuth 1.0a hace falta
 * para SUBIR y para leer lo privado, y eso es otro trabajo: el de la etapa 3 del diseño de SmugMug.
 *
 * **Lo que no se pudo confirmar.** Los nombres de los campos de la respuesta salen de la
 * documentación de la API v2, no de una llamada real: la clave vive sólo en Vercel y esta sesión no
 * pudo leerla. Por eso el mapeo está encerrado en `mapearFoto` (en `album.ts`): si algún nombre no
 * coincide, se corrige ahí y en sus pruebas, y nada más se entera.
 */

const BASE = "https://api.smugmug.com/api/v2";

export type MotivoDeFalla =
  /** El álbum no existe, o fue borrado. */
  | "NO_EXISTE"
  /** El álbum es privado, o la clave no sirve. */
  | "SIN_PERMISO"
  /** SmugMug no respondió, o respondió cualquier cosa. */
  | "SIN_CONEXION";

/** Un `fetch` al que sólo le pasamos la dirección. Se inyecta para poder probar sin red. */
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type DepsSmugmug = {
  fetch?: FetchLike;
  /** Por omisión, `process.env.SMUGMUG_API_KEY`. */
  apiKey?: string;
  /** Por omisión, `Date.now`. Es para poder vencer el caché en las pruebas. */
  ahora?: () => number;
};

export type RespuestaSmugmug<T> = { ok: true; cuerpo: T } | { ok: false; motivo: MotivoDeFalla };

export function claveDeApi(deps: DepsSmugmug): string {
  return (deps.apiKey ?? process.env.SMUGMUG_API_KEY ?? "").trim();
}

function motivoDelEstado(estado: number): MotivoDeFalla {
  if (estado === 404) return "NO_EXISTE";
  if (estado === 401 || estado === 403) return "SIN_PERMISO";
  return "SIN_CONEXION";
}

/**
 * Una llamada de lectura. `ruta` arranca después de `/api/v2`, con sus parámetros ya puestos
 * (ejemplo: `/album/AbCdEf!images?start=1&count=50`). La clave se suma acá.
 */
export async function pedirASmugmug<T>(
  ruta: string,
  deps: DepsSmugmug = {},
): Promise<RespuestaSmugmug<T>> {
  const clave = claveDeApi(deps);
  if (!clave) return { ok: false, motivo: "SIN_PERMISO" };

  const separador = ruta.includes("?") ? "&" : "?";
  const url = `${BASE}${ruta}${separador}APIKey=${encodeURIComponent(clave)}`;
  const pedir = deps.fetch ?? fetch;

  try {
    const r = await pedir(url, { headers: { Accept: "application/json" } });
    if (!r.ok) return { ok: false, motivo: motivoDelEstado(r.status) };
    return { ok: true, cuerpo: (await r.json()) as T };
  } catch {
    return { ok: false, motivo: "SIN_CONEXION" };
  }
}
