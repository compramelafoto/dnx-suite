/**
 * Crear y borrar en SmugMug: la carpeta de una ONG nueva, el álbum de un evento, y el borrado
 * del álbum que quedó vacío.
 *
 * **Es el único archivo que escribe en la cuenta de la institución.** Todo lo demás lee. Por eso
 * acá está también la regla que protege el borrado: antes de borrar se le pregunta a SmugMug
 * cuántas fotos tiene, y con una sola adentro no se toca nada. Lo que nosotros sepamos de la cola
 * de subidas no alcanza: alguien puede haber subido desde SmugMug, y borrar no tiene vuelta atrás.
 *
 * **El nombre de la dirección puede estar tomado.** SmugMug exige que el `UrlName` sea único
 * dentro de la carpeta y contesta 400/409 cuando se repite. Dos coberturas de la misma ONG el
 * mismo día no es raro, así que se reintenta con `-2`, `-3`… en vez de dejar al gestor con un
 * error que no puede arreglar.
 */
import { llamarApi, type CredencialDeSmugmug, type DepsDeApi } from "./api";
import { aAlbum, rutaDeCarpeta, type AlbumDeSmugmug, type CarpetaDeSmugmug, type Fallo } from "./cuenta";
import { conSufijo, urlNameDeTitulo } from "./nombres";

/** Cuántas veces se prueba con otro nombre de dirección antes de rendirse. */
const INTENTOS = 5;

type CarpetaCruda = {
  Name?: string | null;
  UrlPath?: string | null;
  Uri?: string | null;
  WebUri?: string | null;
  Privacy?: string | null;
};

/**
 * Prueba el mismo pedido con nombres de dirección distintos mientras SmugMug diga que ya existe.
 * Sólo reintenta ante `RECHAZADO`: un 401 no se arregla cambiándole el nombre.
 */
async function crearReintentando<T>(
  ruta: string,
  cuerpoBase: Record<string, unknown>,
  urlNameInicial: string,
  leer: (cuerpo: unknown) => T | null,
  credencial: CredencialDeSmugmug,
  deps: DepsDeApi,
): Promise<{ ok: true; valor: T } | Fallo> {
  let ultimoFallo: Fallo = { ok: false, motivo: "RECHAZADO", detalle: null };

  for (let intento = 1; intento <= INTENTOS; intento += 1) {
    const urlName = intento === 1 ? urlNameInicial : conSufijo(urlNameInicial, intento);
    const r = await llamarApi<unknown>(
      { metodo: "POST", ruta, cuerpo: { ...cuerpoBase, UrlName: urlName } },
      credencial,
      deps,
    );

    if (r.ok) {
      const valor = leer(r.cuerpo);
      if (valor) return { ok: true, valor };
      return { ok: false, motivo: "RESPUESTA_RARA", detalle: null };
    }

    ultimoFallo = r;
    if (r.motivo !== "RECHAZADO") return r;
  }

  return ultimoFallo;
}

/**
 * La carpeta de una ONG nueva.
 *
 * `dentroDe` es la carpeta madre —en Foto Positiva, la que agrupa a las ONG—; `null` la pone en
 * la raíz de la cuenta. `privacidad` es la de la carpeta madre: una ONG nueva no estrena una
 * regla distinta a las demás.
 */
export async function crearCarpeta(
  entrada: {
    nickName: string;
    dentroDe: string | null;
    nombre: string;
    privacidad: string | null;
  },
  credencial: CredencialDeSmugmug,
  deps: DepsDeApi = {},
): Promise<{ ok: true; carpeta: CarpetaDeSmugmug } | Fallo> {
  const r = await crearReintentando<CarpetaDeSmugmug>(
    `${rutaDeCarpeta(entrada.nickName, entrada.dentroDe)}!folders`,
    { Name: entrada.nombre, ...(entrada.privacidad ? { Privacy: entrada.privacidad } : {}) },
    urlNameDeTitulo(entrada.nombre),
    (cuerpo) => {
      const c = (cuerpo as { Response?: { Folder?: CarpetaCruda } }).Response?.Folder;
      const urlPath = c?.UrlPath?.trim();
      const uri = c?.Uri?.trim();
      if (!urlPath || !uri) return null;
      return {
        nombre: c?.Name?.trim() || entrada.nombre,
        urlPath: urlPath.startsWith("/") ? urlPath : `/${urlPath}`,
        uri,
        webUri: c?.WebUri?.trim() || null,
        privacidad: c?.Privacy?.trim() || null,
      };
    },
    credencial,
    deps,
  );
  return r.ok ? { ok: true, carpeta: r.valor } : r;
}

/**
 * El álbum del evento, en la carpeta de su ONG.
 *
 * **La privacidad se hereda de la carpeta.** Cuando no se sabe cuál es, no se manda ninguna y
 * decide SmugMug, que es lo mismo que pasa cuando alguien crea un álbum a mano desde su panel.
 * Inventar una acá sería decidir por la institución quién ve las fotos de una ONG.
 */
export async function crearAlbum(
  entrada: {
    nickName: string;
    enCarpeta: string | null;
    nombre: string;
    privacidad: string | null;
  },
  credencial: CredencialDeSmugmug,
  deps: DepsDeApi = {},
): Promise<{ ok: true; album: AlbumDeSmugmug } | Fallo> {
  const r = await crearReintentando<AlbumDeSmugmug>(
    `${rutaDeCarpeta(entrada.nickName, entrada.enCarpeta)}!albums`,
    { Name: entrada.nombre, ...(entrada.privacidad ? { Privacy: entrada.privacidad } : {}) },
    urlNameDeTitulo(entrada.nombre),
    (cuerpo) => aAlbum((cuerpo as { Response?: { Album?: Parameters<typeof aAlbum>[0] } }).Response?.Album ?? {}),
    credencial,
    deps,
  );
  return r.ok ? { ok: true, album: r.valor } : r;
}

/** Los datos del álbum tal como están hoy en SmugMug, sin caché: se usa para decidir el borrado. */
export async function leerAlbum(
  albumKey: string,
  credencial: CredencialDeSmugmug,
  deps: DepsDeApi = {},
): Promise<{ ok: true; album: AlbumDeSmugmug } | Fallo> {
  const r = await llamarApi<{ Response?: { Album?: Parameters<typeof aAlbum>[0] } }>(
    { metodo: "GET", ruta: `/album/${encodeURIComponent(albumKey)}` },
    credencial,
    deps,
  );
  if (!r.ok) return r;
  const album = aAlbum(r.cuerpo.Response?.Album ?? {});
  return album ? { ok: true, album } : { ok: false, motivo: "RESPUESTA_RARA", detalle: null };
}

export type ResultadoDeBorrado =
  | { ok: true; borrado: true }
  | { ok: true; borrado: false; motivo: "TIENE_FOTOS"; cantidadDeFotos: number; webUri: string | null }
  | Fallo;

/**
 * Borra el álbum **sólo si SmugMug confirma que está vacío**.
 *
 * Es la tercera condición de la regla de borrado del diseño, y la que no se puede resolver
 * mirando nuestra base: lo que nosotros no subimos igual puede estar ahí porque alguien lo subió
 * desde SmugMug. Si no se puede leer, no se borra: ante la duda, queda.
 *
 * Un álbum que ya no existe cuenta como borrado. El que lo iba a borrar quería que no esté, y
 * no está.
 */
export async function borrarAlbumVacio(
  albumKey: string,
  credencial: CredencialDeSmugmug,
  deps: DepsDeApi = {},
): Promise<ResultadoDeBorrado> {
  const datos = await leerAlbum(albumKey, credencial, deps);
  if (!datos.ok) {
    if (datos.motivo === "NO_EXISTE") return { ok: true, borrado: true };
    return datos;
  }

  if (datos.album.cantidadDeFotos > 0) {
    return {
      ok: true,
      borrado: false,
      motivo: "TIENE_FOTOS",
      cantidadDeFotos: datos.album.cantidadDeFotos,
      // Va en el aviso al gestor: tiene que poder mirarlo antes de borrarlo a mano.
      webUri: datos.album.webUri,
    };
  }

  const r = await llamarApi<unknown>(
    { metodo: "DELETE", ruta: `/album/${encodeURIComponent(albumKey)}` },
    credencial,
    deps,
  );
  if (!r.ok) return r.motivo === "NO_EXISTE" ? { ok: true, borrado: true } : r;
  return { ok: true, borrado: true };
}

/**
 * Le pone al álbum la clave con la que los voluntarios suben sus fotos.
 *
 * Es lo que en el panel de SmugMug se llama «Guest Uploading»: con esa clave puesta, el álbum
 * queda alcanzable por una dirección de subida que no pide cuenta. Ver `subida-del-voluntario.ts`
 * para por qué esto es mejor que subir desde nuestra pantalla.
 *
 * **Que falle no es grave.** El álbum ya está creado y sirve igual; lo único que se pierde es la
 * comodidad de que el voluntario suba desde el enlace. Por eso devuelve el fallo en vez de tirar.
 */
export async function ponerClaveDeSubida(
  albumKey: string,
  uploadKey: string,
  credencial: CredencialDeSmugmug,
  deps: DepsDeApi = {},
): Promise<{ ok: true; uploadKey: string } | Fallo> {
  const clave = uploadKey?.trim();
  if (!clave) return { ok: false, motivo: "RECHAZADO", detalle: null };

  const r = await llamarApi<unknown>(
    {
      metodo: "PATCH",
      ruta: `/album/${encodeURIComponent(albumKey)}`,
      cuerpo: { UploadKey: clave },
    },
    credencial,
    deps,
  );
  if (!r.ok) return r;
  return { ok: true, uploadKey: clave };
}
