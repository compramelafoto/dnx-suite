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

export function vistaDelListadoDelPortal(input: {
  entregas: readonly EntregaDelPortal[];
  misCoberturas: readonly string[];
}): VistaDelListadoDelPortal {
  const mias_ = new Set(input.misCoberturas);
  const renglones: RenglonDeGaleria[] = input.entregas.map((e) => ({
    ...e,
    etiquetaDeEstado: etiquetaDeEstadoDeEntrega(e.estado),
    href: `/portal/coberturas/galerias/${e.deliverableId}`,
    mia: mias_.has(e.coverageId),
  }));

  const mias = renglones.filter((r) => r.mia);
  const delResto = renglones.filter((r) => !r.mia);

  return {
    mias,
    delResto,
    vacio: renglones.length === 0 ? TEXTOS.vacio : null,
    // Sólo cuando hay algo que ofrecerle a cambio: si no hay NADA, el texto de vacío ya lo dice.
    sinPropias: mias.length === 0 && delResto.length > 0 ? TEXTOS.sinPropias : null,
  };
}

/**
 * Quién es, con sesión, quien le pide una foto suelta a FOTOFFICE.
 *
 * Dos puertas y un orden que importa:
 *
 * 1. **El equipo de la institución**, por nivel del módulo de coberturas.
 * 2. **El voluntario del portal**, por ficha de socio con perfil de colaborador habilitado.
 *
 * El equipo va primero porque una misma persona puede ser las dos cosas —socia de la institución
 * y parte del equipo que la administra— y si ganara el portal, un gestor que además es socio
 * perdería permisos justo al bajar una foto.
 *
 * **Esto tapa un hueco real.** La ruta de la foto suelta sólo conocía la primera puerta, que pide
 * nivel del módulo; el voluntario del portal no lo tiene, así que su pantalla le mostraba fotos
 * que al tocarlas lo mandaban al tablero.
 *
 * `null` es «ninguna de las dos»: la ruta devuelve 404 y no explica por qué, igual que todos los
 * demás casos en que algo no se puede bajar.
 */
export function publicoInternoDeGaleria(input: {
  /** Nivel en el módulo de coberturas, o `null` si no pertenece al equipo de ninguna. */
  equipo: { puedeVer: boolean; puedeCoordinar: boolean } | null;
  /** Ficha de socio con perfil de colaborador, o `null` si no tiene. */
  voluntario: { habilitado: boolean; asignado: boolean } | null;
}): PublicoDeGaleria | null {
  if (input.equipo?.puedeVer) {
    return input.equipo.puedeCoordinar ? "GESTOR" : "VOLUNTARIO";
  }
  if (input.voluntario?.habilitado) {
    return publicoDelVoluntario({ asignado: input.voluntario.asignado });
  }
  return null;
}
