/**
 * Qué puede hacer cada público con la galería de una entrega de cobertura.
 *
 * Hay tres públicos reales y uno que es un matiz del primero:
 *
 * - **El voluntario asignado** sube fotos a la galería de SU cobertura y, al terminar, la manda
 *   a la ONG o a revisión del gestor.
 * - **El voluntario** (cualquier otro del padrón) ve las galerías de las demás coberturas de su
 *   institución, en cualquier estado, sin poder tocarlas. Lo decidió Daniel el 09/12: «los
 *   voluntarios sólo pueden editar los álbumes que tienen asignados, pero pueden ver todos».
 * - **El gestor del evento** administra cualquier galería de su institución, elige el tamaño que
 *   se ofrece y da o quita el acceso de la ONG.
 * - **La ONG** entra por un enlace con clave, sin usuario ni contraseña, y sólo ve el evento de
 *   ese enlace. Nunca administra, nunca elige tamaño y nunca sube.
 *
 * **El estado de la entrega abre y cierra la puerta de la ONG.** Mientras la entrega está
 * armándose o volvió con observaciones, la ONG no ve nada, incluso si ya tiene el enlace en la
 * mano: la ruta pública se cierra sin que nadie tenga que anular el token. Eso es a propósito,
 * porque devolver una galería a revisión es una acción cotidiana del gestor y no debería
 * obligarlo a acordarse de cortar un enlace.
 *
 * **`albumPermiteDescargas` sólo tapa «descargar todas».** Ese botón es lo único que sale de
 * FOTOFFICE hacia el circuito propio de SmugMug, así que si el álbum tiene las descargas
 * apagadas, el botón no aparece. La foto suelta no depende de eso: la sirve FOTOFFICE leyendo
 * del CDN, y así está decidido en el diseño («el visor nunca rompe y nunca fuerza nada»).
 * FOTOFFICE no cambia la configuración de un álbum para que algo funcione.
 *
 * Función pura, sin Prisma ni red: quien la llama le pasa el público ya resuelto (lo hace
 * `lib/coverages/access.ts` para las pantallas internas, y el token para la de la ONG).
 */

export type PublicoDeGaleria =
  /** Coordinación del módulo: `coverages.coordinate`. */
  | "GESTOR"
  /** El voluntario que tiene la asignación aceptada de ESTA cobertura. */
  | "VOLUNTARIO_ASIGNADO"
  /** Cualquier otro voluntario del padrón de la institución. */
  | "VOLUNTARIO"
  /** Quien entra por el enlace con clave de la entrega. */
  | "ONG";

/** Los estados de `CoverageDeliverable.status`, tal cual están en el esquema. */
export type EstadoEntrega =
  | "PENDIENTE"
  | "EN_PREPARACION"
  | "ENTREGADO"
  | "OBSERVADO"
  | "APROBADO"
  | "CERRADO";

/**
 * Los estados en que la entrega ya pasó el visto bueno y la ONG puede entrar.
 *
 * `CERRADO` está incluido porque la entrega se cierra AL mandarle el enlace a la ONG: si
 * quedara afuera, el acceso se apagaría en el mismo momento en que se da.
 */
export const ESTADOS_APROBADOS: readonly EstadoEntrega[] = ["ENTREGADO", "APROBADO", "CERRADO"];

export type PermisosDeGaleria = {
  /** Ve la grilla y el visor. */
  ver: boolean;
  /** Sube fotos al álbum (etapa 3 del diseño de SmugMug, todavía sin construir). */
  subir: boolean;
  /** Renombra, reordena, borra, manda a revisión, aprueba o devuelve. */
  administrar: boolean;
  /** Elige si esta entrega se ofrece en original o en liviana. */
  elegirTamano: boolean;
  /** Genera, reenvía, regenera o anula el enlace de la ONG. */
  darAccesoAOng: boolean;
  /** Baja una foto suelta, en el tamaño que eligió el gestor. */
  descargarFoto: boolean;
  /** Ve el botón «descargar todas», que lleva al circuito de SmugMug. */
  descargarTodo: boolean;
};

const SIN_PERMISOS: PermisosDeGaleria = {
  ver: false,
  subir: false,
  administrar: false,
  elegirTamano: false,
  darAccesoAOng: false,
  descargarFoto: false,
  descargarTodo: false,
};

export function permisosDeGaleria(input: {
  publico: PublicoDeGaleria;
  estado: EstadoEntrega;
  albumPermiteDescargas: boolean;
}): PermisosDeGaleria {
  const { publico, estado, albumPermiteDescargas } = input;
  const aprobada = ESTADOS_APROBADOS.includes(estado);

  // La ONG es el único público cuya puerta la abre el estado de la entrega.
  if (publico === "ONG") {
    if (!aprobada) return SIN_PERMISOS;
    return {
      ...SIN_PERMISOS,
      ver: true,
      descargarFoto: true,
      descargarTodo: albumPermiteDescargas,
    };
  }

  // Los tres públicos internos ven la galería en cualquier estado.
  const esGestor = publico === "GESTOR";
  return {
    ver: true,
    subir: esGestor || publico === "VOLUNTARIO_ASIGNADO",
    administrar: esGestor,
    elegirTamano: esGestor,
    darAccesoAOng: esGestor && aprobada,
    descargarFoto: true,
    descargarTodo: albumPermiteDescargas,
  };
}
