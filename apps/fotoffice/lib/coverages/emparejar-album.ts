/**
 * Emparejar una entrega de galería con su álbum de SmugMug. Dependencias inyectadas: la base y la
 * red entran por `deps`, así que la regla se prueba sin una ni otra.
 *
 * **Es la pieza que más se va a usar.** De las 476 entregas de Foto Positiva, 137 ya tienen su
 * álbum —escritas a mano por SQL— y 339 son un enlace suelto que se abre en otra pestaña: 289
 * apuntan a Google Fotos, que Google dio de baja, y 30 a una cuenta de SmugMug que ya no existe.
 * Emparejarlas es lo que hace que esas galerías se vean adentro de FotOffice.
 *
 * **Se comprueba que el álbum exista en la cuenta conectada antes de guardarlo.** La clave viene
 * de un campo del formulario: sin esta comprobación, una entrega podría quedar apuntando a un
 * álbum que no existe —y la galería mostraría un aviso que nadie sabe arreglar— o, peor, a uno de
 * otra cuenta.
 */
import type { AlbumDeSmugmug, Fallo } from "@/lib/integrations/smugmug/cuenta";

/** Las claves de álbum de SmugMug son letras y números, nada más. */
const FORMA_DE_CLAVE = /^[A-Za-z0-9]{3,32}$/;

/**
 * La clave del álbum de lo que alguien pegó en el campo.
 *
 * Acepta la clave pelada y la dirección de la API. La dirección pública de la galería no lleva la
 * clave adentro, así que acá devuelve `null`: para ésa está `loQueEscribieron`, que la reconoce y
 * se la hace resolver a SmugMug.
 */
export function claveDeLoQueEscribieron(texto: string): string | null {
  const limpio = (texto ?? "").trim();
  if (!limpio) return null;

  const deLaApi = /\/api\/v2\/album\/([A-Za-z0-9]{3,32})\/?$/.exec(limpio);
  if (deLaApi) return deLaApi[1]!;

  return FORMA_DE_CLAVE.test(limpio) ? limpio : null;
}

export type LoEscrito =
  | { tipo: "clave"; clave: string }
  | { tipo: "direccion"; direccion: string };

/**
 * Qué es lo que alguien pegó en el campo: una clave, o la dirección pública de la galería.
 *
 * **La dirección pública es lo que una persona copia del navegador**, así que rechazarla era
 * pedirle que fuera a buscar una clave que no sabe dónde está. Esa dirección no lleva la clave
 * adentro, pero con la cuenta conectada se la puede resolver SmugMug, y eso es lo que se hace.
 *
 * Sólo se aceptan direcciones de `smugmug.com`: se mira el host entero, no cómo termina el texto,
 * porque `https://nosmugmug.com/...` termina igual y no es la misma casa.
 */
export function loQueEscribieron(texto: string): LoEscrito | null {
  const limpio = (texto ?? "").trim();
  if (!limpio) return null;

  const clave = claveDeLoQueEscribieron(limpio);
  if (clave) return { tipo: "clave", clave };

  if (!/^https?:\/\//i.test(limpio)) return null;
  let url: URL;
  try {
    url = new URL(limpio);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (host !== "smugmug.com" && !host.endsWith(".smugmug.com")) return null;
  if (!url.pathname || url.pathname === "/") return null;

  // La consulta y el ancla no son parte de la galería: `?foo=1` y `#x` sólo ensucian la búsqueda.
  return { tipo: "direccion", direccion: `${url.origin}${url.pathname}`.replace(/\/$/, "") };
}

export type DepsDeEmparejar = {
  /** Lee el álbum de la cuenta conectada: es la comprobación de que existe y es de ella. */
  leerAlbum: (albumKey: string) => Promise<{ ok: true; album: AlbumDeSmugmug } | Fallo>;
  /** Resuelve la dirección pública de una galería al álbum que vive ahí. Misma comprobación. */
  albumPorDireccion: (direccion: string) => Promise<{ ok: true; album: AlbumDeSmugmug } | Fallo>;
  /** Escribe en la entrega. Devuelve cuántas filas tocó: 0 = no era de esta institución. */
  guardar: (datos: {
    workspaceId: string;
    deliverableId: string;
    externalProvider: string;
    externalAlbumUri: string;
    externalAlbumKey: string;
  }) => Promise<number>;
  anotar: (nota: string) => Promise<void>;
};

export type ResultadoDeEmparejar =
  | { ok: true; album: AlbumDeSmugmug }
  | { ok: false; error: string };

/** Lo que se le dice a quien empareja cuando SmugMug no deja leer el álbum. */
function avisoDeLectura(motivo: Fallo["motivo"], tipo: LoEscrito["tipo"] = "clave"): string {
  if (motivo === "NO_EXISTE") {
    return tipo === "direccion"
      ? "En esa dirección no hay ningún álbum de la cuenta de SmugMug conectada. Fijate que sea la dirección de una galería y no la de una carpeta, o elegila de la lista de arriba."
      : "Ese álbum no está en la cuenta de SmugMug conectada. Revisá la clave, o buscalo en la lista de arriba.";
  }
  if (motivo === "SIN_PERMISO") {
    return "SmugMug no aceptó la cuenta conectada. Hay que volver a conectar SmugMug desde Integraciones.";
  }
  return "SmugMug no contestó en este momento. Probá de nuevo en un rato.";
}

export async function emparejarAlbum(
  ctx: {
    workspaceId: string;
    coverageId: string;
    deliverableId: string;
    userId: number | null;
    actorLabel: string;
  },
  loEscrito: string,
  deps: DepsDeEmparejar,
): Promise<ResultadoDeEmparejar> {
  if (!loEscrito?.trim()) return { ok: false, error: "Elegí un álbum de la lista o pegá su clave." };

  const escrito = loQueEscribieron(loEscrito);
  if (!escrito) {
    return {
      ok: false,
      error:
        "Eso no es ni la clave de un álbum ni la dirección de una galería de SmugMug. La clave son letras y números, como «AbCdEf»; la dirección empieza con «https://» y sigue con el nombre de la cuenta.",
    };
  }

  const leido =
    escrito.tipo === "clave"
      ? await deps.leerAlbum(escrito.clave)
      : await deps.albumPorDireccion(escrito.direccion);
  if (!leido.ok) return { ok: false, error: avisoDeLectura(leido.motivo, escrito.tipo) };

  const filas = await deps.guardar({
    workspaceId: ctx.workspaceId,
    deliverableId: ctx.deliverableId,
    externalProvider: "SMUGMUG",
    externalAlbumUri: leido.album.uri,
    externalAlbumKey: leido.album.albumKey,
  });
  if (filas === 0) return { ok: false, error: "Esa entrega no se encontró." };

  await deps.anotar(
    `Emparejada con el álbum «${leido.album.nombre}» de SmugMug (${leido.album.albumKey}), ` +
      `${leido.album.cantidadDeFotos} fotos.`,
  );

  return { ok: true, album: leido.album };
}
