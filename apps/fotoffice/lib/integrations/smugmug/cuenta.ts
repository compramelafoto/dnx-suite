/**
 * Leer la cuenta de SmugMug conectada: quién es, qué carpetas tiene y qué álbumes hay en cada una.
 *
 * Es lo que necesita el gestor para **elegir** —la carpeta de una ONG, el álbum de una entrega—,
 * no para administrar SmugMug desde adentro de FOTOFFICE. Eso quedó afuera a propósito: la cuenta
 * de Foto Positiva tiene años de material y reconstruir SmugMug acá sería otro producto.
 *
 * **Los nombres de los campos salen de la documentación de la API v2.** Todo el mapeo está
 * encerrado en este archivo (`aCarpeta`, `aAlbum`): si alguno no coincide con lo que contesta la
 * cuenta real, se corrige acá y en sus pruebas, y ninguna pantalla se entera.
 */
import { llamarApi, type CredencialDeSmugmug, type DepsDeApi, type MotivoDeApi } from "./api";

/** Cuántas filas se piden de una. Más que esto en una carpeta de ONG no pasa. */
const POR_PAGINA = 200;

export type Fallo = { ok: false; motivo: MotivoDeApi; detalle: string | null };

export type CuentaDeSmugmug = {
  /** El apodo de la cuenta (`fotopositiva`). Con esto se arman todas las rutas. */
  nickName: string;
  nombre: string | null;
  webUri: string | null;
};

export type CarpetaDeSmugmug = {
  nombre: string;
  /** La ruta dentro de la cuenta, con barra adelante: `/ONGs/Banco-de-Alimentos`. */
  urlPath: string;
  uri: string;
  webUri: string | null;
  /** `Public` | `Unlisted` | `Private`, como lo dice SmugMug. El álbum nuevo la hereda. */
  privacidad: string | null;
};

export type AlbumDeSmugmug = {
  albumKey: string;
  nombre: string;
  uri: string;
  webUri: string | null;
  urlPath: string | null;
  cantidadDeFotos: number;
  privacidad: string | null;
  /** La clave de subida de invitados, cuando el álbum tiene una. Ver `subida-del-voluntario.ts`. */
  uploadKey: string | null;
};

/**
 * La ruta de una carpeta en la API. `null` es la carpeta raíz de la cuenta.
 *
 * Cada tramo se codifica por separado: codificar la ruta entera convertiría las barras en `%2F`
 * y SmugMug contestaría 404.
 */
export function rutaDeCarpeta(nickName: string, urlPath: string | null): string {
  const base = `/folder/user/${encodeURIComponent(nickName)}`;
  const limpio = (urlPath ?? "").replace(/^\/+|\/+$/g, "");
  if (!limpio) return base;
  const tramos = limpio.split("/").map((t) => encodeURIComponent(t));
  return `${base}/${tramos.join("/")}`;
}

type RespuestaDeUsuario = { Response?: { User?: { NickName?: string; Name?: string | null; WebUri?: string | null } } };

export async function cuentaConectada(
  credencial: CredencialDeSmugmug,
  deps: DepsDeApi = {},
): Promise<{ ok: true; cuenta: CuentaDeSmugmug } | Fallo> {
  const r = await llamarApi<RespuestaDeUsuario>({ metodo: "GET", ruta: "!authuser" }, credencial, deps);
  if (!r.ok) return r;

  const u = r.cuerpo.Response?.User;
  const nickName = u?.NickName?.trim();
  // Sin apodo no se puede armar ninguna ruta: vale lo mismo que no haber podido leer.
  if (!nickName) return { ok: false, motivo: "RESPUESTA_RARA", detalle: null };

  return {
    ok: true,
    cuenta: {
      nickName,
      nombre: u?.Name?.trim() || null,
      webUri: u?.WebUri?.trim() || null,
    },
  };
}

type CarpetaCruda = {
  Name?: string | null;
  UrlPath?: string | null;
  Uri?: string | null;
  WebUri?: string | null;
  Privacy?: string | null;
};

type RespuestaDeCarpetas = { Response?: { Folder?: CarpetaCruda[]; Pages?: { Total?: number } } };

function aCarpeta(c: CarpetaCruda): CarpetaDeSmugmug | null {
  const urlPath = c.UrlPath?.trim();
  const uri = c.Uri?.trim();
  // Sin ruta no se puede entrar ni crear nada adentro: no sirve para elegir.
  if (!urlPath || !uri) return null;
  return {
    nombre: c.Name?.trim() || urlPath,
    urlPath: urlPath.startsWith("/") ? urlPath : `/${urlPath}`,
    uri,
    webUri: c.WebUri?.trim() || null,
    privacidad: c.Privacy?.trim() || null,
  };
}

/**
 * Las carpetas que cuelgan de una. `hayMas` avisa cuando SmugMug dice que hay más de las que
 * entraron en una página: la pantalla lo dice en vez de mentir con una lista cortada en silencio.
 */
export async function carpetasDe(
  nickName: string,
  urlPath: string | null,
  credencial: CredencialDeSmugmug,
  deps: DepsDeApi = {},
): Promise<{ ok: true; carpetas: CarpetaDeSmugmug[]; hayMas: boolean } | Fallo> {
  const r = await llamarApi<RespuestaDeCarpetas>(
    { metodo: "GET", ruta: `${rutaDeCarpeta(nickName, urlPath)}!folders?start=1&count=${POR_PAGINA}` },
    credencial,
    deps,
  );
  if (!r.ok) return r;

  const crudas = r.cuerpo.Response?.Folder ?? [];
  const carpetas = crudas.map(aCarpeta).filter((c): c is CarpetaDeSmugmug => c !== null);
  const total = r.cuerpo.Response?.Pages?.Total ?? crudas.length;
  return { ok: true, carpetas, hayMas: total > crudas.length };
}

type AlbumCrudo = {
  AlbumKey?: string | null;
  Name?: string | null;
  Uri?: string | null;
  WebUri?: string | null;
  UrlPath?: string | null;
  ImageCount?: number | null;
  Privacy?: string | null;
  UploadKey?: string | null;
};

type RespuestaDeAlbumes = { Response?: { Album?: AlbumCrudo[]; Pages?: { Total?: number } } };

export function aAlbum(a: AlbumCrudo): AlbumDeSmugmug | null {
  const albumKey = a.AlbumKey?.trim();
  if (!albumKey) return null;
  return {
    albumKey,
    nombre: a.Name?.trim() || albumKey,
    uri: a.Uri?.trim() || `/api/v2/album/${albumKey}`,
    webUri: a.WebUri?.trim() || null,
    urlPath: a.UrlPath?.trim() || null,
    cantidadDeFotos: a.ImageCount ?? 0,
    privacidad: a.Privacy?.trim() || null,
    uploadKey: a.UploadKey?.trim() || null,
  };
}

type RespuestaDeBusqueda = {
  Response?: { Locator?: string; Album?: AlbumCrudo };
};

/**
 * El álbum que vive en una dirección pública de SmugMug.
 *
 * **Es lo que una persona copia del navegador.** Esa dirección no lleva la clave adentro, pero
 * SmugMug la resuelve con `!weburilookup`, así que no hace falta pedirle a nadie que busque una
 * clave que no sabe dónde está.
 *
 * Si la dirección es de una carpeta, de una foto o de cualquier otra cosa que no sea un álbum, se
 * contesta `NO_EXISTE`: para quien empareja, el resultado es el mismo —ahí no hay álbum— y el
 * aviso que ya existe le sirve igual.
 */
export async function albumPorDireccion(
  direccion: string,
  credencial: CredencialDeSmugmug,
  deps: DepsDeApi = {},
): Promise<{ ok: true; album: AlbumDeSmugmug } | Fallo> {
  const r = await llamarApi<RespuestaDeBusqueda>(
    { metodo: "GET", ruta: `!weburilookup?WebUri=${encodeURIComponent(direccion)}` },
    credencial,
    deps,
  );
  if (!r.ok) return r;

  const cuerpo = r.cuerpo.Response;
  if (cuerpo?.Locator !== "Album") return { ok: false, motivo: "NO_EXISTE", detalle: null };

  const album = aAlbum(cuerpo.Album ?? {});
  if (!album) return { ok: false, motivo: "RESPUESTA_RARA", detalle: null };
  return { ok: true, album };
}

/** Los álbumes de una carpeta, para poder emparejar una entrega con el suyo. */
export async function albumesDeCarpeta(
  nickName: string,
  urlPath: string | null,
  credencial: CredencialDeSmugmug,
  deps: DepsDeApi = {},
): Promise<{ ok: true; albumes: AlbumDeSmugmug[]; hayMas: boolean } | Fallo> {
  const r = await llamarApi<RespuestaDeAlbumes>(
    { metodo: "GET", ruta: `${rutaDeCarpeta(nickName, urlPath)}!albums?start=1&count=${POR_PAGINA}` },
    credencial,
    deps,
  );
  if (!r.ok) return r;

  const crudos = r.cuerpo.Response?.Album ?? [];
  const albumes = crudos.map(aAlbum).filter((a): a is AlbumDeSmugmug => a !== null);
  const total = r.cuerpo.Response?.Pages?.Total ?? crudos.length;
  return { ok: true, albumes, hayMas: total > crudos.length };
}
