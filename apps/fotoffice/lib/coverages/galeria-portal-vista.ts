/**
 * Lo que el voluntario ve en el portal: el listado de galerías de su institución.
 *
 * El diseño del 09/12 lo dejó escrito y el del 10/12 lo ubicó: el voluntario ve las galerías de
 * las coberturas que cubrió **y las de todas las demás de su institución, en cualquier estado**,
 * sin poder tocarlas. Lo decidió Daniel: «los voluntarios sólo pueden editar los álbumes que
 * tienen asignados, pero pueden ver todos». Ver el trabajo de los demás es parte de cómo
 * aprenden.
 *
 * **Por qué dos grupos y no una lista sola:** las coberturas que cubrió son su trabajo y las
 * busca por nombre propio; las del resto las mira. Mezcladas, lo suyo se pierde entre 580 ajenas.
 *
 * **Por qué sin miniatura:** dibujar una miniatura por renglón obligaría a pedirle a SmugMug un
 * álbum por renglón. Veinte renglones serían veinte pedidos a la red para pintar una lista, y la
 * lista no es para mirar fotos: es para elegir cuál abrir.
 *
 * Módulo puro: sin Prisma, sin red y sin React. Quien lo llama trae las entregas ya filtradas por
 * institución y la lista de coberturas donde esta persona tiene asignación aceptada.
 */
import { etiquetaDeEstadoDeEntrega } from "./galeria-vista";
import type { EstadoEntrega, PublicoDeGaleria } from "./galeria-permisos";

/**
 * Cuántas galerías trae cada página del listado.
 *
 * Veinte, no cincuenta como la grilla de fotos: acá cada renglón es un evento y la institución
 * grande del padrón (Foto Positiva) tiene 580 coberturas importadas. Con una sola consulta por
 * página y sin miniaturas, el listado no depende de SmugMug para dibujarse.
 */
export const GALERIAS_POR_PAGINA = 20;

/**
 * Tope de galerías propias que se muestran de una vez.
 *
 * Van sin paginar porque son pocas —un voluntario cubre decenas de eventos, no cientos— pero un
 * tope hace falta igual: nadie quiere descubrir el día que alguien cubrió 400 coberturas que la
 * pantalla trae las 400.
 */
export const MIS_GALERIAS_TOPE = 60;

/** Lo que el listado necesita de cada entrega. Nada más: así se prueba sin base. */
export type EntregaDelPortal = {
  deliverableId: string;
  coverageId: string;
  /** El nombre del evento como lo va a leer el voluntario. */
  titulo: string;
  estado: EstadoEntrega;
  /** Cuándo fue el evento. Las importadas del histórico pueden no tenerlo. */
  cuando: Date | null;
  ciudad: string | null;
  /** Si ya está emparejada con su álbum de SmugMug. */
  emparejada: boolean;
};

export type RenglonDeGaleria = EntregaDelPortal & {
  /** El estado como lo lee una persona. */
  etiquetaDeEstado: string;
  /** La dirección del visor del portal. */
  href: string;
  /** Si esta cobertura es una de las que cubrió. */
  mia: boolean;
};

export type VistaDelListadoDelPortal = {
  /** Las de las coberturas que cubrió, en el orden en que vinieron. */
  mias: RenglonDeGaleria[];
  /** Las demás de la institución, en el orden en que vinieron. */
  delResto: RenglonDeGaleria[];
  /** Texto cuando la institución no tiene ninguna galería todavía. */
  vacio: string | null;
  /** Texto cuando no cubrió ninguna todavía, pero sí hay galerías de otros. */
  sinPropias: string | null;
};

const TEXTOS = {
  vacio:
    "En esta institución todavía no hay ninguna galería cargada. Cuando se publique la primera, la vas a ver acá.",
  sinPropias:
    "Todavía no cubriste ninguna cobertura con galería. Mientras tanto, podés mirar las del resto del equipo.",
};

/**
 * Qué público es esta persona para ESTA cobertura.
 *
 * Es una línea, y por eso vive acá en vez de repetirse en las dos pantallas: el listado y el
 * visor tienen que estar de acuerdo, y la tabla de permisos distingue al voluntario que cubrió
 * el evento del que sólo lo mira (el primero sube fotos cuando esa etapa exista; el segundo no).
 */
export function publicoDelVoluntario(input: { asignado: boolean }): PublicoDeGaleria {
  return input.asignado ? "VOLUNTARIO_ASIGNADO" : "VOLUNTARIO";
}

/**
 * Decora los dos grupos y elige el texto de vacío. **No parte nada**: los grupos vienen
 * separados de la base.
 *
 * Partirlos acá era un error que se veía recién con 580 coberturas: el listado trae 20 por
 * página ordenadas por fecha del evento, así que «las que cubriste» mostraba sólo las propias
 * que por casualidad cayeran en la página mirada. Un voluntario que cubrió un evento de 2016
 * abría la página 1 y leía «todavía no cubriste ninguna», con su trabajo 25 páginas más adelante.
 */
export function vistaDelListadoDelPortal(input: {
  /** Las de las coberturas que cubrió. Vienen todas, sin paginar: son pocas. */
  mias: readonly EntregaDelPortal[];
  /** Las demás de la institución, ya paginadas y ya sin las suyas. */
  delResto: readonly EntregaDelPortal[];
}): VistaDelListadoDelPortal {
  const mias = input.mias.map((e) => renglon(e, true));
  const delResto = input.delResto.map((e) => renglon(e, false));

  return {
    mias,
    delResto,
    vacio: mias.length === 0 && delResto.length === 0 ? TEXTOS.vacio : null,
    // Sólo cuando hay algo que ofrecerle a cambio: si no hay NADA, el texto de vacío ya lo dice.
    sinPropias: mias.length === 0 && delResto.length > 0 ? TEXTOS.sinPropias : null,
  };
}

function renglon(e: EntregaDelPortal, mia: boolean): RenglonDeGaleria {
  return {
    ...e,
    etiquetaDeEstado: etiquetaDeEstadoDeEntrega(e.estado),
    href: `/portal/coberturas/galerias/${e.deliverableId}`,
    mia,
  };
}


/**
 * Quién, con sesión, le pide una foto suelta a FOTOFFICE, **y de qué institución**.
 *
 * Dos puertas y un orden que importa:
 *
 * 1. **El equipo de la institución**, por nivel del módulo de coberturas.
 * 2. **El voluntario del portal**, por ficha de socio con perfil de colaborador habilitado.
 *
 * El equipo va primero porque una misma persona puede ser las dos cosas en la MISMA institución
 * —socia y parte del equipo que la administra— y si ganara el portal, un gestor que además es
 * socio perdería permisos justo al bajar una foto.
 *
 * **Pero la institución viaja junto con el público, y la puerta del equipo sólo vale si la
 * entrega es de SU institución.** Las dos puertas resuelven la institución con cookies distintas:
 * la del panel con el selector de institución (que sin cookie prefiere DNX Estudio) y la del
 * portal con la ficha de socio. Sin esta condición, alguien que es equipo de una institución y
 * socio de otra veía la grilla de fotos en el portal y recibía 404 en todas las descargas: la
 * puerta del equipo contestaba la institución del panel y la entrega no estaba ahí.
 *
 * `null` es «ninguna de las dos»: la ruta devuelve 404 y no explica por qué, igual que todos los
 * demás casos en que algo no se puede bajar.
 */
export type PuertaDeDescarga = { workspaceId: string; publico: PublicoDeGaleria };

export function puertaDeLaDescarga(input: {
  /** Nivel en el módulo de coberturas de su institución activa, o `null` si no es de ningún equipo. */
  equipo: {
    workspaceId: string;
    puedeVer: boolean;
    puedeCoordinar: boolean;
    /** Si la entrega pedida pertenece a esa institución. */
    entregaEsDeSuInstitucion: boolean;
  } | null;
  /** Ficha de socio con perfil de colaborador, o `null` si no tiene. */
  voluntario: { workspaceId: string; habilitado: boolean; asignado: boolean } | null;
}): PuertaDeDescarga | null {
  const { equipo, voluntario } = input;

  if (equipo?.puedeVer && equipo.entregaEsDeSuInstitucion) {
    return {
      workspaceId: equipo.workspaceId,
      publico: equipo.puedeCoordinar ? "GESTOR" : "VOLUNTARIO",
    };
  }

  if (voluntario?.habilitado) {
    return {
      workspaceId: voluntario.workspaceId,
      publico: publicoDelVoluntario({ asignado: voluntario.asignado }),
    };
  }

  return null;
}
