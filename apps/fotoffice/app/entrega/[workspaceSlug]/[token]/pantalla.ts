import {
  resolverAccesoPorToken,
  type CtxDeAcceso,
} from "@/lib/coverages/galeria-acceso";
import type { PermisosDeGaleria } from "@/lib/coverages/galeria-permisos";
import { vistaDeGaleria, type EntregaDeGaleria } from "@/lib/coverages/galeria-vista";
import type { DepsSmugmug, PaginaDeAlbum } from "@/lib/smugmug/album";

/**
 * Qué ve la organización cuando abre su enlace. Decide todo y no dibuja nada: la página la dibuja.
 *
 * **Cuatro pantallas, y las tres que no son la galería no cuentan secretos:**
 *
 * - `GALERIA` — las fotos de su evento, con el botón de bajar una suelta y el de bajar todas.
 * - `EN_REVISION` — la entrega volvió a revisión. El mismo enlace vuelve a andar cuando se
 *   apruebe, y eso se le dice, para que no escriba pensando que se le rompió.
 * - `NO_DISPONIBLE` — las fotos no se pueden mostrar ahora: el álbum no se pudo leer, o la
 *   entrega todavía no está emparejada con su álbum. **El motivo no se le cuenta**: que un álbum
 *   esté mal configurado en SmugMug es un problema de la institución, no información que le sirva
 *   a quien mira, y nombrarlo sólo le daría datos de cómo está armado todo por dentro. El gestor
 *   sí ve el motivo exacto en su panel.
 * - `NO_EXISTE` — el enlace no abre nada. Token con mala forma, inexistente, anulado o de otra
 *   institución: **todos dicen exactamente lo mismo**, así que nadie puede averiguar probando qué
 *   enlaces existieron. Y dice a quién pedirle uno nuevo, que es lo único útil en ese momento.
 *
 * **La visita se registra acá y se puede apagar.** Cuando el gestor abre el enlace para ver cómo
 * quedó, no cuenta: si contara, su propio panel le diría «ya la vieron» antes de haberlo mandado.
 */
export type TipoDePantalla = "GALERIA" | "EN_REVISION" | "NO_DISPONIBLE" | "NO_EXISTE";

export type PantallaDeEntrega = {
  tipo: TipoDePantalla;
  texto?: string;
  /** Cómo se llama el álbum. */
  titulo?: string | null;
  pagina?: PaginaDeAlbum;
  permisos: PermisosDeGaleria;
  urlDescargarTodas: string | null;
  /** Para la ruta que sirve una foto suelta. Sólo cuando el enlace abrió algo. */
  accessId?: string;
  deliverableId?: string;
};

export type EntradaDePantalla = {
  workspaceSlug: string;
  token: string;
  pagina?: number;
  ctx: Pick<CtxDeAcceso, "clave" | "repo" | "ahora">;
  /** La entrega, ya filtrada por institución. */
  leerEntrega: (input: {
    deliverableId: string;
    workspaceId: string;
  }) => Promise<EntregaDeGaleria | null>;
  albumDeps?: DepsSmugmug;
  /** False cuando la abre alguien del equipo de la institución. */
  registrarVisita?: boolean;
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

const TEXTOS = {
  cerrado:
    "Este enlace no está disponible. Si lo necesitás, pedile uno nuevo a la institución que te lo mandó.",
  enRevision:
    "Las fotos de tu evento están en revisión. Cuando la institución las apruebe, este mismo enlace vuelve a mostrarlas: no hace falta que te manden otro.",
  noDisponible:
    "Las fotos de tu evento todavía no se pueden mostrar. La institución ya está avisada; si pasa un rato y sigue igual, escribile.",
};

export async function pantallaDeEntrega(
  entrada: EntradaDePantalla,
): Promise<PantallaDeEntrega> {
  const acceso = await resolverAccesoPorToken(
    entrada.ctx,
    entrada.workspaceSlug,
    entrada.token,
    { registrarVisita: entrada.registrarVisita },
  );
  if (acceso.tipo !== "OK") {
    return { tipo: "NO_EXISTE", texto: TEXTOS.cerrado, permisos: SIN_PERMISOS, urlDescargarTodas: null };
  }

  const entrega = await entrada.leerEntrega({
    deliverableId: acceso.deliverableId,
    workspaceId: acceso.workspaceId,
  });
  // Un acceso que apunta a una entrega que ya no está es un enlace cerrado, no un error.
  if (!entrega) {
    return { tipo: "NO_EXISTE", texto: TEXTOS.cerrado, permisos: SIN_PERMISOS, urlDescargarTodas: null };
  }

  const vista = await vistaDeGaleria({
    deliverable: entrega,
    publico: "ONG",
    pagina: entrada.pagina,
    albumDeps: entrada.albumDeps,
  });

  const comun = {
    permisos: vista.permisos,
    accessId: acceso.accessId,
    deliverableId: acceso.deliverableId,
  };

  if (!vista.permisos.ver) {
    return { tipo: "EN_REVISION", texto: TEXTOS.enRevision, urlDescargarTodas: null, ...comun };
  }

  if (vista.tipo !== "GRILLA" || !vista.pagina) {
    // Acá caen el álbum ilegible y la entrega sin emparejar. El motivo se queda adentro.
    return {
      tipo: "NO_DISPONIBLE",
      texto: TEXTOS.noDisponible,
      urlDescargarTodas: null,
      ...comun,
    };
  }

  return {
    tipo: "GALERIA",
    titulo: vista.titulo,
    pagina: vista.pagina,
    urlDescargarTodas: vista.urlDescargarTodas,
    ...comun,
  };
}
