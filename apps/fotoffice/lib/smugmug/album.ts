/**
 * Las fotos de un álbum de SmugMug, de a una página y con caché corto.
 *
 * **Por qué paginado.** El álbum más grande de Foto Positiva tiene 1.386 fotos. Pedirlas todas en
 * cada carga de pantalla sería lento para quien mira y maleducado con SmugMug.
 *
 * **Por qué el caché.** Cinco minutos, en memoria y por instancia, como el freno de
 * `lib/coverages/rate-limit.ts`. Una galería que varias personas abren seguido se pide una vez.
 * No hace falta nada compartido: si una instancia no lo tiene, pregunta de nuevo y listo.
 *
 * **Los tamaños.** SmugMug sirve cada foto en tamaños fijos, y la dirección sólo cambia en un
 * tramo: `/photos/<clave>/0/<hash>/<TAMAÑO>/<clave>.<ext>`. Comprobado el 09/12/2026 contra una
 * foto real: `O`, `X3`, `X2`, `L`, `Th` y `S` responden todos 200. Por eso los tamaños se derivan
 * de la dirección en vez de pedirle a la API una lista aparte.
 */
import { pedirASmugmug, type DepsSmugmug, type MotivoDeFalla } from "./cliente";

export type { DepsSmugmug, MotivoDeFalla };

/** Los tramos de tamaño del CDN. `O` es el archivo tal cual se subió. */
export type TamanoSmugmug = "Th" | "S" | "L" | "X2" | "X3" | "O";

/** «Liviana» es X3Large: 1.600 px de lado mayor. Lo decidió Daniel el 09/12/2026. */
export const TAMANO_LIVIANA: TamanoSmugmug = "X3";
/** El tamaño con el que se ve una foto en grande dentro del visor. */
export const TAMANO_VISTA: TamanoSmugmug = "X2";
/** El de la grilla. */
export const TAMANO_MINIATURA: TamanoSmugmug = "Th";

const CACHE_MS = 5 * 60 * 1000;

export type FotoDeAlbum = {
  imageKey: string;
  titulo: string | null;
  miniatura: string;
  vista: string;
  liviana: string;
  original: string;
  ancho: number;
  alto: number;
};

export type PaginaDeAlbum = {
  fotos: FotoDeAlbum[];
  /** Cuántas fotos tiene el álbum entero, no esta página. */
  total: number;
  pagina: number;
  porPagina: number;
};

export type ResultadoAlbum =
  | { ok: true; pagina: PaginaDeAlbum }
  | { ok: false; motivo: MotivoDeFalla };

/** Lo que devuelve SmugMug. Los nombres salen de su documentación: ver `cliente.ts`. */
type AlbumImageCrudo = {
  ImageKey?: string;
  Title?: string | null;
  Caption?: string | null;
  ThumbnailUrl?: string;
  ArchivedUri?: string;
  OriginalWidth?: number;
  OriginalHeight?: number;
};

type RespuestaDeImagenes = {
  Response?: {
    AlbumImage?: AlbumImageCrudo[];
    Pages?: { Total?: number };
  };
};

/** `/photos/<clave>/0/<hash>/<TAMAÑO>/<archivo>` — el penúltimo tramo es el tamaño. */
const FORMA_DEL_CDN = /^(https:\/\/photos\.smugmug\.com\/.+\/)([A-Za-z0-9]+)(\/[^/]+)$/;

/** La misma foto en otro tamaño. Si la dirección no tiene la forma esperada, vuelve sin tocar. */
export function urlDeTamano(url: string, tamano: TamanoSmugmug): string {
  const m = FORMA_DEL_CDN.exec(url);
  if (!m) return url;
  return `${m[1]}${tamano}${m[3]}`;
}

export function mapearFoto(crudo: AlbumImageCrudo): FotoDeAlbum | null {
  const imageKey = crudo.ImageKey?.trim();
  const base = crudo.ThumbnailUrl?.trim() || crudo.ArchivedUri?.trim();
  if (!imageKey || !base) return null;

  const titulo = (crudo.Title ?? crudo.Caption ?? "").trim();
  return {
    imageKey,
    titulo: titulo || null,
    miniatura: urlDeTamano(base, TAMANO_MINIATURA),
    vista: urlDeTamano(base, TAMANO_VISTA),
    liviana: urlDeTamano(base, TAMANO_LIVIANA),
    original: crudo.ArchivedUri?.trim() || urlDeTamano(base, "O"),
    ancho: crudo.OriginalWidth ?? 0,
    alto: crudo.OriginalHeight ?? 0,
  };
}

type EnCache = { guardadoEn: number; pagina: PaginaDeAlbum };
const cache = new Map<string, EnCache>();

type EnCacheDatos = { guardadoEn: number; album: DatosDeAlbum };
const cacheDatos = new Map<string, EnCacheDatos>();

/** Para las pruebas: el caché es de módulo y si no se limpia una prueba contamina a la siguiente. */
export function limpiarCacheDeAlbumes(): void {
  cache.clear();
  cacheDatos.clear();
}

/** Para las pruebas: cuántas entradas hay guardadas. */
export function tamanoDelCacheDeAlbumes(): number {
  return cache.size + cacheDatos.size;
}

/** Desde cuántas entradas vale la pena recorrer el mapa para podar. */
const PODAR_DESDE = 200;

/**
 * Limpieza perezosa, igual que el freno de `lib/geocode/rate-limit.ts`: sólo cuando el mapa ya
 * creció, y sólo lo vencido.
 *
 * Hace falta porque **el número de página lo elige quien mira** (`?p=` en la dirección de la
 * organización, `?gp=` en la ficha). Sin podar, cada número distinto deja una entrada con hasta
 * 50 fotos adentro para siempre en la memoria de esa instancia. Vencido no es lo mismo que
 * borrado: una entrada vieja se ignora al leerla, pero ocupa igual.
 */
function podar<T extends { guardadoEn: number }>(mapa: Map<string, T>, ahora: number): void {
  if (mapa.size < PODAR_DESDE) return;
  for (const [clave, entrada] of mapa.entries()) {
    if (ahora - entrada.guardadoEn >= CACHE_MS) mapa.delete(clave);
  }
}

type RespuestaDeImagen = { Response?: { AlbumImage?: AlbumImageCrudo } };

export type ResultadoDeFoto =
  | { ok: true; foto: FotoDeAlbum }
  | { ok: false; motivo: MotivoDeFalla };

/**
 * Una foto suelta, **pedida dentro de su álbum**.
 *
 * Es la comprobación de que la foto pertenece a ese álbum, y no un detalle de eficiencia: la ruta
 * de descarga recibe la clave de la foto por la dirección, así que sin esto alguien con un enlace
 * de una entrega podría bajar cualquier foto de la cuenta de SmugMug cambiando esa clave. SmugMug
 * contesta 404 cuando la foto no está en ese álbum, y eso vuelve como `NO_EXISTE`.
 *
 * El `-0` del final es la versión de la imagen en el álbum: es lo que pide su API.
 */
export async function fotoDeAlbum(
  albumKey: string,
  imageKey: string,
  deps: DepsSmugmug = {},
): Promise<ResultadoDeFoto> {
  const r = await pedirASmugmug<RespuestaDeImagen>(
    `/album/${encodeURIComponent(albumKey)}/image/${encodeURIComponent(imageKey)}-0`,
    deps,
  );
  if (!r.ok) return { ok: false, motivo: r.motivo };

  const crudo = r.cuerpo.Response?.AlbumImage;
  const foto = crudo ? mapearFoto(crudo) : null;
  return foto ? { ok: true, foto } : { ok: false, motivo: "NO_EXISTE" };
}

/** El álbum en sí, no sus fotos: cómo se llama, dónde se ve y si se puede bajar entero. */
export type DatosDeAlbum = {
  titulo: string | null;
  /** La página del álbum en SmugMug. Es la que lleva el botón «descargar todas». */
  webUri: string | null;
  permiteDescargas: boolean;
  /** Cuántas fotos tiene, según SmugMug. */
  total: number;
};

export type ResultadoDatosDeAlbum =
  | { ok: true; album: DatosDeAlbum }
  | { ok: false; motivo: MotivoDeFalla };

type AlbumCrudo = {
  Title?: string | null;
  Name?: string | null;
  WebUri?: string | null;
  ImageCount?: number;
  Downloadable?: boolean;
};

type RespuestaDeAlbum = { Response?: { Album?: AlbumCrudo } };

/**
 * Los datos del álbum, con el mismo caché corto que sus fotos.
 *
 * **`permiteDescargas` se asume verdadero si SmugMug no manda el dato.** El nombre del campo sale
 * de la documentación de la API v2 y esta sesión no pudo comprobarlo contra la cuenta real (la
 * clave vive sólo en Vercel). Si el campo no viniera, el botón «descargar todas» se sigue viendo,
 * que es el caso normal —todas las carpetas de entregas cuelgan de una carpeta pública— y lo peor
 * que puede pasar es que lleve a una página de SmugMug donde ese botón no está. Al revés, un
 * `undefined` tomado por «no permite» escondería una función que sí existe, y nadie se enteraría.
 */
export async function datosDeAlbum(
  albumKey: string,
  deps: DepsSmugmug = {},
): Promise<ResultadoDatosDeAlbum> {
  const ahora = deps.ahora ?? Date.now;
  const guardado = cacheDatos.get(albumKey);
  if (guardado && ahora() - guardado.guardadoEn < CACHE_MS) {
    return { ok: true, album: guardado.album };
  }

  const r = await pedirASmugmug<RespuestaDeAlbum>(
    `/album/${encodeURIComponent(albumKey)}`,
    deps,
  );
  if (!r.ok) return r;

  const crudo = r.cuerpo.Response?.Album ?? {};
  const titulo = (crudo.Title ?? crudo.Name ?? "").trim();
  const album: DatosDeAlbum = {
    titulo: titulo || null,
    webUri: crudo.WebUri?.trim() || null,
    permiteDescargas: crudo.Downloadable !== false,
    total: crudo.ImageCount ?? 0,
  };

  podar(cacheDatos, ahora());
  cacheDatos.set(albumKey, { guardadoEn: ahora(), album });
  return { ok: true, album };
}

export async function listarFotosDeAlbum(
  albumKey: string,
  opciones: { pagina: number; porPagina: number },
  deps: DepsSmugmug = {},
): Promise<ResultadoAlbum> {
  const pagina = Math.max(1, Math.trunc(opciones.pagina) || 1);
  const porPagina = Math.max(1, Math.trunc(opciones.porPagina) || 1);
  const ahora = deps.ahora ?? Date.now;

  const llave = `${albumKey}|${pagina}|${porPagina}`;
  const guardado = cache.get(llave);
  if (guardado && ahora() - guardado.guardadoEn < CACHE_MS) {
    return { ok: true, pagina: guardado.pagina };
  }

  // `start` es de base 1 en SmugMug: la página 2 de 50 arranca en la foto 51.
  const start = (pagina - 1) * porPagina + 1;
  const ruta = `/album/${encodeURIComponent(albumKey)}!images?start=${start}&count=${porPagina}`;
  const r = await pedirASmugmug<RespuestaDeImagenes>(ruta, deps);
  if (!r.ok) return r;

  const crudas = r.cuerpo.Response?.AlbumImage ?? [];
  const fotos = crudas.map(mapearFoto).filter((f): f is FotoDeAlbum => f !== null);
  const resultado: PaginaDeAlbum = {
    fotos,
    total: r.cuerpo.Response?.Pages?.Total ?? fotos.length,
    pagina,
    porPagina,
  };

  podar(cache, ahora());
  cache.set(llave, { guardadoEn: ahora(), pagina: resultado });
  return { ok: true, pagina: resultado };
}
