import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@repo/db";
import { conversar, MODELO_CLAUDE, type ClienteClaude } from "../agentes/claude";
import { claveDeUnidad, textoDeLote, type LoteCargado } from "./carga-masiva";
import { armarPedidoCarga, MAX_ARCHIVOS_CARGA, parsearLoteIa, SISTEMA_CARGA, type ArchivoCarga } from "./carga-masiva-ia";
import { almacenPlanConfigurado, borrarArchivoMaterial, leerArchivoMaterial, urlSubidaMaterial } from "./plan-almacen";
import { validarArchivoMaterial } from "./planificacion";
import { contarPaginasPdf, imagenParaIa } from "./tp-ia-archivos";
import { MAX_BYTES_PEDIDO_IA } from "./tp-ia";

/**
 * «Cargar muchas clases»: crea de una vez las unidades y clases de un lote, y (opcional) le pide a
 * la IA que arme el lote a partir de la planificación que la docente ya tiene escrita. Lo que arma
 * la IA vuelve como TEXTO para que la docente lo revise: nada se crea sin que ella lo confirme.
 */

const MAX_PAGINAS_PDF = 100;
/** Para la IA: deja margen dentro de los 300 s de la función. */
const PLAZO_IA_MS = 270_000;

async function planDelEspacio(workspaceId: string, id: string) {
  const plan = await prisma.docentePlanificacion.findFirst({ where: { id, workspaceId }, select: { id: true } });
  if (!plan) throw new Error("NO_EXISTE");
  return plan;
}

/**
 * Crea el lote al final de la planificación. Una unidad con el mismo nombre que una que ya existe
 * (sin mirar mayúsculas, acentos ni «Unidad N:») suma sus clases ahí; las clases sin unidad van a
 * la última unidad (o a una «Unidad 1» nueva si no hay ninguna). Todo o nada.
 */
export async function crearClasesEnLote(
  workspaceId: string,
  planificacionId: string,
  lote: LoteCargado,
): Promise<{ unidadesNuevas: number; clases: number }> {
  await planDelEspacio(workspaceId, planificacionId);
  return prisma.$transaction(
    async (tx) => {
      const existentes = await tx.docentePlanUnidad.findMany({
        where: { planificacionId },
        orderBy: { orden: "asc" },
        select: { id: true, titulo: true, orden: true },
      });
      const porClave = new Map(existentes.map((u) => [claveDeUnidad(u.titulo), u.id]));
      let siguienteOrden = existentes.length ? existentes[existentes.length - 1].orden + 1 : 0;
      let ultima: string | null = existentes.length ? existentes[existentes.length - 1].id : null;
      let unidadesNuevas = 0;
      let clases = 0;

      const crearUnidad = async (titulo: string) => {
        const u = await tx.docentePlanUnidad.create({ data: { planificacionId, orden: siguienteOrden++, titulo } });
        unidadesNuevas++;
        porClave.set(claveDeUnidad(titulo), u.id);
        return u.id;
      };

      for (const u of lote.unidades) {
        let unidadId: string;
        if (u.titulo === null) {
          unidadId = ultima ?? (await crearUnidad("Unidad 1"));
        } else {
          const clave = claveDeUnidad(u.titulo);
          unidadId = (clave && porClave.get(clave)) || (await crearUnidad(u.titulo));
        }
        ultima = unidadId;
        if (u.clases.length === 0) continue;
        const ultimaClase = await tx.docentePlanClase.findFirst({ where: { unidadId }, orderBy: { orden: "desc" }, select: { orden: true } });
        const base = ultimaClase ? ultimaClase.orden + 1 : 0;
        await tx.docentePlanClase.createMany({
          data: u.clases.map((c, i) => ({
            planificacionId,
            unidadId,
            orden: base + i,
            titulo: c.titulo,
            temas: c.temas.trim(),
            tarea: c.tarea?.trim() || null,
            paraTraer: c.paraTraer?.trim() || null,
          })),
        });
        clases += u.clases.length;
      }
      return { unidadesNuevas, clases };
    },
    { timeout: 30_000 },
  );
}

// ── Leer la planificación con la IA ────────────────────────────────────────────────────────

const prefijoCarga = (planificacionId: string) => `registro-docente/carga/${planificacionId}/`;

/** URL firmada para subir un archivo de la planificación escrita (PDF o foto), que se borra después de leerlo. */
export async function pedirSubidaCarga(
  workspaceId: string,
  planificacionId: string,
  a: { mime: string; tamano: number },
): Promise<{ ok: true; clave: string; url: string } | { ok: false; error: string }> {
  await planDelEspacio(workspaceId, planificacionId);
  const error = validarArchivoMaterial(a.mime, a.tamano);
  if (error) return { ok: false, error };
  if (!almacenPlanConfigurado()) return { ok: false, error: "El almacenamiento de archivos no está configurado." };
  const ext = a.mime === "application/pdf" ? "pdf" : a.mime === "image/png" ? "png" : a.mime === "image/webp" ? "webp" : "jpg";
  const clave = `${prefijoCarga(planificacionId)}${randomUUID()}.${ext}`;
  const url = await urlSubidaMaterial(clave, a.mime, a.tamano);
  return { ok: true, clave, url };
}

export type ResultadoIaCarga = { ok: true; texto: string; clases: number } | { ok: false; error: string };

/**
 * Le pide a la IA que ordene la planificación (texto pegado y/o archivos subidos) y devuelve el
 * lote como texto para revisar. Los archivos se borran siempre al terminar, salga bien o mal.
 */
export async function armarClasesConIa(
  workspaceId: string,
  planificacionId: string,
  d: { texto: string | null; indicaciones: string | null; claves: string[] },
  opciones: { cliente?: ClienteClaude | null; ahora?: () => number } = {},
): Promise<ResultadoIaCarga> {
  await planDelEspacio(workspaceId, planificacionId);
  // Sólo claves de esta planificación: nunca se lee otra cosa del almacenamiento.
  const claves = [...new Set(d.claves)].filter((c) => c.startsWith(prefijoCarga(planificacionId)) && !c.includes(".."));
  try {
    if (claves.length > MAX_ARCHIVOS_CARGA) return { ok: false, error: `Se pueden subir hasta ${MAX_ARCHIVOS_CARGA} archivos de una vez.` };
    if (!d.texto?.trim() && claves.length === 0) return { ok: false, error: "Pegá el texto de tu planificación o subí el archivo." };

    const archivos: ArchivoCarga[] = [];
    let bytes = 0;
    for (const clave of claves) {
      const crudo = await leerArchivoMaterial(clave);
      if (clave.endsWith(".pdf")) {
        let paginas: number;
        try {
          paginas = await contarPaginasPdf(crudo);
        } catch {
          return { ok: false, error: "No pudimos abrir uno de los PDF. Probá guardarlo de nuevo como PDF." };
        }
        if (paginas > MAX_PAGINAS_PDF) return { ok: false, error: `El PDF tiene ${paginas} páginas: se pueden leer hasta ${MAX_PAGINAS_PDF}.` };
        bytes += crudo.byteLength;
        archivos.push({ tipo: "pdf", mediaType: "application/pdf", base64: Buffer.from(crudo).toString("base64") });
      } else {
        const img = await imagenParaIa(crudo);
        bytes += img.byteLength;
        archivos.push({ tipo: "imagen", mediaType: "image/jpeg", base64: Buffer.from(img).toString("base64") });
      }
    }
    if (bytes > MAX_BYTES_PEDIDO_IA) return { ok: false, error: "Los archivos pesan demasiado juntos. Probá con menos fotos o un PDF más liviano." };

    const ahora = opciones.ahora ?? Date.now;
    const res = await conversar({
      sistema: SISTEMA_CARGA,
      pedido: armarPedidoCarga({ texto: d.texto, indicaciones: d.indicaciones, archivos }),
      modelo: process.env.REGISTRO_DOCENTE_IA_MODELO?.trim() || MODELO_CLAUDE,
      conBusqueda: false,
      parsear: parsearLoteIa,
      hasta: ahora() + PLAZO_IA_MS,
      deps: { cliente: opciones.cliente, ahora },
    });
    if (!res.ok) {
      console.warn("[carga-masiva] la IA no pudo armar las clases", planificacionId, res.falla, res.motivo);
      return {
        ok: false,
        error:
          res.falla === "SERVICIO"
            ? "La IA no está disponible en este momento. Probá en un rato, o escribí la lista a mano."
            : "La IA no pudo ordenar tu planificación. Probá de nuevo, con menos páginas, o escribí la lista a mano.",
      };
    }
    const clases = res.valor.unidades.reduce((n, u) => n + u.clases.length, 0);
    return { ok: true, texto: textoDeLote(res.valor), clases };
  } finally {
    await Promise.all(claves.map((c) => borrarArchivoMaterial(c).catch((e) => console.warn("[carga-masiva] no se pudo borrar", e))));
  }
}
