/**
 * Qué se dibuja cuando alguien abre la galería de una entrega de cobertura.
 *
 * Es la única función que decide, y la usan las tres pantallas: el panel dentro de la ficha de la
 * cobertura (gestor y voluntarios), la puerta con enlace de la ONG, y la ruta que sirve una foto
 * suelta. Así los tres lugares dicen lo mismo y no hay que acordarse de repetir una regla.
 *
 * **Tres resultados, ninguno es una pantalla roja:**
 *
 * - `GRILLA` — se pudo leer el álbum: van las fotos de ESA página y el total del álbum entero.
 * - `SOLO_ENLACE` — la entrega todavía no está emparejada con su álbum de SmugMug. Es el caso de
 *   las 44 entregas que ya existen: tienen la dirección guardada y nada más. Se muestra el enlace
 *   tal cual, con una línea que lo explica, y **no se le pregunta nada a SmugMug**.
 * - `AVISO` — o el álbum no se pudo leer (borrado, privado, SmugMug caído), o quien mira no
 *   puede ver esta entrega todavía. En los dos casos una línea en español y la ficha sigue
 *   funcionando.
 *
 * **La puerta de la ONG la cierra el estado, no el token.** Si la entrega vuelve a `OBSERVADO`
 * después de que el enlace se mandó, acá se corta: no sale ni un pedido a la red y la ONG ve un
 * aviso. Nadie tiene que acordarse de anular el enlace para que eso pase, y cuando la entrega se
 * vuelve a aprobar el mismo enlace funciona de nuevo.
 *
 * **`albumPermiteDescargas` se puede pasar o dejar que lo lea.** Si no viene, sale de los datos
 * del álbum (`datosDeAlbum`). Viene cuando quien llama ya los leyó y no quiere pedirlos otra vez.
 *
 * Módulo puro en lo que importa: la red entra por `albumDeps`, así que todo esto se prueba sin
 * clave de SmugMug y sin base (ver `galeria-vista.test.ts`).
 */
import {
  datosDeAlbum,
  listarFotosDeAlbum,
  type DepsSmugmug,
  type MotivoDeFalla,
  type PaginaDeAlbum,
} from "../smugmug/album";
import {
  permisosDeGaleria,
  type EstadoEntrega,
  type PermisosDeGaleria,
  type PublicoDeGaleria,
} from "./galeria-permisos";
import { estadoDelEnlaceGuardado, type EstadoDeEnlaceGuardado } from "./galeria-enlace-guardado";

/** De cuántas fotos es cada página de la grilla. */
export const FOTOS_POR_PAGINA = 50;

/** Lo que la vista necesita de `CoverageDeliverable`. Nada más: así se prueba sin Prisma. */
export type EntregaDeGaleria = {
  id: string;
  status: EstadoEntrega;
  /** El enlace que se guardó cuando la galería vivía afuera. */
  url: string | null;
  /** `/api/v2/album/AbCdEf` cuando la entrega ya se emparejó con su álbum. */
  externalAlbumUri: string | null;
  externalAlbumKey: string | null;
};

export type EntradaDeVista = {
  deliverable: EntregaDeGaleria;
  publico: PublicoDeGaleria;
  /** Desde 1. */
  pagina?: number;
  porPagina?: number;
  /** Si no viene, se lee del álbum. */
  albumPermiteDescargas?: boolean;
  albumDeps?: DepsSmugmug;
};

export type VistaDeGaleria = {
  tipo: "GRILLA" | "SOLO_ENLACE" | "AVISO";
  /** El aviso en español, cuando `tipo` es `AVISO` o `SOLO_ENLACE`. */
  texto?: string;
  /** El enlace guardado, cuando `tipo` es `SOLO_ENLACE`. */
  url?: string;
  pagina?: PaginaDeAlbum;
  /** Cómo se llama el álbum en SmugMug. */
  titulo?: string | null;
  permisos: PermisosDeGaleria;
  /** La página del álbum en SmugMug, o null si no permite descargas o no se pudo leer. */
  urlDescargarTodas: string | null;
};

/** El estado de la entrega como lo lee una persona. En el esquema vive en mayúsculas de máquina. */
const ETIQUETAS_DE_ESTADO: Record<EstadoEntrega, string> = {
  PENDIENTE: "Pendiente",
  EN_PREPARACION: "En preparación",
  ENTREGADO: "Entregada",
  OBSERVADO: "Con observaciones",
  APROBADO: "Aprobada",
  CERRADO: "Cerrada",
};

export function etiquetaDeEstadoDeEntrega(estado: EstadoEntrega): string {
  return ETIQUETAS_DE_ESTADO[estado] ?? "Pendiente";
}

/**
 * La clave del álbum: la columna si está, y si no el último tramo de la dirección.
 *
 * El emparejamiento llena las dos columnas, pero una entrega cargada a mano puede tener sólo la
 * dirección. Sacarla de ahí es barato y evita que la galería quede muda por una columna vacía.
 */
export function claveDeAlbum(entrega: EntregaDeGaleria): string | null {
  const clave = entrega.externalAlbumKey?.trim();
  if (clave) return clave;
  const uri = entrega.externalAlbumUri?.trim();
  if (!uri) return null;
  const ultimo = uri.split("/").filter(Boolean).pop();
  return ultimo || null;
}

/**
 * Qué se dice de una entrega que no está emparejada, según sirva o no su enlace guardado.
 *
 * Los tres casos que no sirven terminan igual —hay que emparejar el álbum— pero el motivo
 * cambia qué hacer antes: el de la cuenta de baja necesita que alguien encuentre las fotos en
 * la cuenta nueva, y el de la frase suelta necesita que alguien lea qué quiso decir.
 */
const TEXTO_DEL_ENLACE_GUARDADO: Record<EstadoDeEnlaceGuardado["estado"], string> = {
  SIRVE:
    "Esta entrega todavía no está emparejada con su álbum de SmugMug, así que acá va el enlace tal cual se guardó.",
  CUENTA_BORRADA:
    "El enlace guardado apunta a una cuenta de SmugMug que ya no existe, así que no abre nada. Hay que emparejar esta entrega con su álbum en la cuenta nueva.",
  NO_ES_ENLACE:
    "Lo que quedó guardado en el campo del enlace no es una dirección, así que no hay nada que abrir. Hay que emparejar esta entrega con su álbum.",
  SIN_ENLACE:
    "De esta entrega no quedó guardado ningún enlace. Hay que emparejarla con su álbum para poder ver las fotos.",
};

/** Qué le decimos a quien mira cuando SmugMug no nos deja leer el álbum. */
function avisoDeFalla(motivo: MotivoDeFalla): string {
  if (motivo === "NO_EXISTE") {
    return "El álbum de esta entrega no se pudo leer: ya no está en SmugMug. Revisá en SmugMug si se borró o se movió de carpeta.";
  }
  if (motivo === "SIN_PERMISO") {
    return "El álbum de esta entrega no se pudo leer porque no es público. Revisá la privacidad de su carpeta en SmugMug: FOTOFFICE no la cambia por su cuenta.";
  }
  return "El álbum de esta entrega no se pudo leer en este momento. Suele ser SmugMug, que no contestó. Probá de nuevo en un rato.";
}

export async function vistaDeGaleria(entrada: EntradaDeVista): Promise<VistaDeGaleria> {
  const { deliverable, publico, albumDeps = {} } = entrada;
  const pagina = Math.max(1, Math.trunc(entrada.pagina ?? 1) || 1);
  const porPagina = Math.max(1, Math.trunc(entrada.porPagina ?? FOTOS_POR_PAGINA) || FOTOS_POR_PAGINA);

  // Primero, sin salir a la red: ¿esta persona puede ver esta entrega?
  const permisosSiVe = permisosDeGaleria({
    publico,
    estado: deliverable.status,
    albumPermiteDescargas: entrada.albumPermiteDescargas ?? true,
  });
  if (!permisosSiVe.ver) {
    return {
      tipo: "AVISO",
      texto:
        "Esta entrega todavía no está disponible. La institución la está revisando; cuando esté lista, este mismo enlace vuelve a funcionar.",
      permisos: permisosSiVe,
      urlDescargarTodas: null,
    };
  }

  const clave = claveDeAlbum(deliverable);
  if (!clave) {
    // Sin álbum emparejado sólo queda el enlace guardado, y no todos llevan a alguna parte. El
    // que no abre no se ofrece: se dice por qué, que es lo único que ayuda a arreglarlo.
    const enlace = estadoDelEnlaceGuardado(deliverable.url);
    return {
      tipo: "SOLO_ENLACE",
      texto: TEXTO_DEL_ENLACE_GUARDADO[enlace.estado],
      url: enlace.estado === "SIRVE" ? enlace.url : undefined,
      permisos: permisosSiVe,
      urlDescargarTodas: null,
    };
  }

  const datos = await datosDeAlbum(clave, albumDeps);
  if (!datos.ok) {
    return {
      tipo: "AVISO",
      texto: avisoDeFalla(datos.motivo),
      url: deliverable.url ?? undefined,
      permisos: permisosSiVe,
      urlDescargarTodas: null,
    };
  }

  const permiteDescargas = entrada.albumPermiteDescargas ?? datos.album.permiteDescargas;
  const permisos = permisosDeGaleria({
    publico,
    estado: deliverable.status,
    albumPermiteDescargas: permiteDescargas,
  });

  // La página pedida se acota al álbum. Viene de la dirección (`?p=` o `?gp=`), así que sin esto
  // `?p=999` pedía una página vacía: la grilla decía «el álbum todavía no tiene fotos» y el pie,
  // al lado, «1.386 fotos · página 999 de 28». Además, cada número distinto dejaba su entrada en
  // el caché del módulo, y el número lo elige quien mira.
  const paginas = Math.max(1, Math.ceil(datos.album.total / porPagina));
  const paginaReal = Math.min(pagina, paginas);

  const fotos = await listarFotosDeAlbum(clave, { pagina: paginaReal, porPagina }, albumDeps);
  if (!fotos.ok) {
    return {
      tipo: "AVISO",
      texto: avisoDeFalla(fotos.motivo),
      url: deliverable.url ?? undefined,
      titulo: datos.album.titulo,
      permisos,
      urlDescargarTodas: null,
    };
  }

  return {
    tipo: "GRILLA",
    pagina: fotos.pagina,
    titulo: datos.album.titulo,
    permisos,
    urlDescargarTodas: permisos.descargarTodo
      ? (datos.album.webUri ?? deliverable.url ?? null)
      : null,
  };
}
