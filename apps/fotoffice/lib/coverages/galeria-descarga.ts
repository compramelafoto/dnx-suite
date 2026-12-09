/**
 * Bajar **una** foto de una galería de cobertura. Módulo de lógica, sin red propia ni Prisma.
 *
 * **Por qué la sirve FOTOFFICE y no SmugMug.** Si el botón apuntara al CDN, el tamaño elegido
 * dejaría de valer (la dirección del original se adivina cambiando un tramo) y no habría forma de
 * saber qué se bajó. Sirviéndola acá, el tamaño es el que el gestor eligió y la descarga queda
 * registrada.
 *
 * **Tres comprobaciones, en este orden:** que la entrega exista y sea de esa institución (eso lo
 * garantiza quien la lee y la pasa), que el público tenga permiso de bajar una foto suelta, y que
 * la foto pertenezca a ese álbum. La última es la que importa: la clave de la foto viene en la
 * dirección, así que sin ella cualquiera con un enlace podría bajar otra foto de la cuenta
 * cambiando esa clave.
 *
 * **Todo lo que no se puede bajar devuelve el mismo texto.** Entrega que no existe, foto de otro
 * álbum, entrega sin aprobar: nadie puede averiguar probando qué existe y qué no.
 *
 * **El «descargar todas» no pasa por acá**: es un enlace a la página del álbum en SmugMug, que
 * prepara el archivo y lo manda por correo. Esa descarga la registra SmugMug, no nosotros.
 */
import {
  claveDeAlbum,
  type EntregaDeGaleria,
} from "./galeria-vista";
import { permisosDeGaleria, type EstadoEntrega, type PublicoDeGaleria } from "./galeria-permisos";
import { tamanoDeDescarga, type TamanoDeDescarga } from "./galeria-tamano";
import { fotoDeAlbum, type DepsSmugmug } from "@/lib/smugmug/album";

export type EntregaDeDescarga = EntregaDeGaleria & { downloadSize: string };

export type ResultadoDeDescarga =
  | {
      ok: true;
      /** La dirección del CDN que hay que pedir y devolver en streaming. */
      urlPedida: string;
      /** Con el que se guarda en la computadora de quien la baja. */
      nombreDeArchivo: string;
      tamano: TamanoDeDescarga;
    }
  | { ok: false; error: string };

const NO_DISPONIBLE =
  "Esa foto no está disponible. Volvé a abrir el enlace de la galería y probá desde ahí.";

/** Un nombre de archivo que no rompe nada: sin acentos raros, sin barras, sin espacios. */
function nombreDeArchivo(titulo: string | null, imageKey: string, url: string): string {
  const extension = /\.([a-zA-Z0-9]{2,4})(?:\?|$)/.exec(url)?.[1]?.toLowerCase() ?? "jpg";
  const limpio = (titulo ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 60);
  return `${limpio || imageKey}.${extension}`;
}

export async function descargarFoto(entrada: {
  /** Ya leída y filtrada por institución por quien llama. `null` si no se encontró. */
  deliverable: EntregaDeDescarga | null;
  imageKey: string;
  publico: PublicoDeGaleria;
  albumDeps?: DepsSmugmug;
  /** El acceso de la organización, cuando entra por su enlace. Sólo entonces se registra. */
  accessId?: string | null;
  workspaceId?: string;
  registrar?: (input: {
    accessId: string;
    workspaceId: string;
    imageKey: string;
    size: TamanoDeDescarga;
  }) => Promise<void>;
}): Promise<ResultadoDeDescarga> {
  const entrega = entrada.deliverable;
  if (!entrega) return { ok: false, error: NO_DISPONIBLE };

  // El álbum podría tener las descargas apagadas en SmugMug; eso apaga el «descargar todas», no
  // la foto suelta, que la sirve FOTOFFICE. Por eso acá no hace falta leer el álbum primero.
  const permisos = permisosDeGaleria({
    publico: entrada.publico,
    estado: entrega.status as EstadoEntrega,
    albumPermiteDescargas: true,
  });
  if (!permisos.descargarFoto) return { ok: false, error: NO_DISPONIBLE };

  const albumKey = claveDeAlbum(entrega);
  if (!albumKey) return { ok: false, error: NO_DISPONIBLE };

  const foto = await fotoDeAlbum(albumKey, entrada.imageKey, entrada.albumDeps);
  if (!foto.ok) return { ok: false, error: NO_DISPONIBLE };

  const tamano = tamanoDeDescarga(entrega.downloadSize);
  const urlPedida = tamano === "ORIGINAL" ? foto.foto.original : foto.foto.liviana;

  // Se registra antes de servir: una descarga que empezó y se cortó a mitad igual es una descarga,
  // y el gestor prefiere verla de más que no verla.
  if (entrada.publico === "ONG" && entrada.accessId && entrada.workspaceId && entrada.registrar) {
    await entrada.registrar({
      accessId: entrada.accessId,
      workspaceId: entrada.workspaceId,
      imageKey: foto.foto.imageKey,
      size: tamano,
    });
  }

  return {
    ok: true,
    urlPedida,
    nombreDeArchivo: nombreDeArchivo(foto.foto.titulo, foto.foto.imageKey, urlPedida),
    tamano,
  };
}
