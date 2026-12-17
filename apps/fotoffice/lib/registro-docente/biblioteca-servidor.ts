import "server-only";
import { randomUUID } from "node:crypto";
import { prisma, Prisma } from "@repo/db";
import {
  armarContenidoVersion,
  claveMaterialBiblioteca,
  claveMaterialPlan,
  esMaterialListo,
  generarTokenEnlace,
  type ContenidoVersion,
  type MaterialPublicado,
} from "./planificacion";
import { borrarArchivoMaterial, copiarMaterial, esArchivoInexistente, urlVistaMaterial } from "./plan-almacen";
import { obtenerPlanificacion } from "./plan-servidor";

/**
 * Biblioteca de planificaciones: cada publicación es una foto fija (`DocenteBibliotecaVersion`) con
 * su propio contenido y sus propias copias de los archivos bajo `registro-docente/biblioteca/`. Así,
 * si la autora borra su planificación o un archivo, la versión sigue funcionando.
 *
 * Las consultas de la biblioteca leen sólo `DocenteBibliotecaVersion`: nunca cursos, estudiantes,
 * notas, asistencia ni avance. Las notas privadas nunca entran (ver `armarContenidoVersion`).
 */

const POR_PAGINA = 20;
const VISIBILIDADES = ["PUBLICA", "ENLACE"] as const;

export type FichaVersion = {
  id: string;
  titulo: string;
  materia: string;
  anio: string;
  nivel: string;
  autorNombre: string;
  numero: number;
  publicadaAt: Date;
  cantidadUnidades: number;
  cantidadClases: number;
  copias: number;
};

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
type VersionFila = NonNullable<Awaited<ReturnType<typeof prisma.docenteBibliotecaVersion.findFirst>>>;

function noExiste(): never {
  throw new Error("NO_EXISTE");
}

function texto(v: string | null | undefined): string | null {
  const t = v?.trim();
  return t ? t : null;
}

function ficha(v: VersionFila): FichaVersion {
  return {
    id: v.id,
    titulo: v.titulo,
    materia: v.materia,
    anio: v.anio,
    nivel: v.nivel,
    autorNombre: v.autorNombre,
    numero: v.numero,
    publicadaAt: v.publicadaAt,
    cantidadUnidades: v.cantidadUnidades,
    cantidadClases: v.cantidadClases,
    copias: v.copias,
  };
}

function contenidoDe(v: VersionFila): ContenidoVersion {
  const c = v.contenido as unknown as ContenidoVersion | null;
  return c && Array.isArray(c.unidades) ? c : { unidades: [] };
}

/** Borra archivos de R2 sin frenar: un objeto huérfano no rompe nada. */
async function borrarArchivosSinFrenar(claves: string[]): Promise<void> {
  for (const clave of claves) {
    try {
      await borrarArchivoMaterial(clave);
    } catch (err) {
      console.error("[biblioteca] no se pudo borrar el archivo", clave, err);
    }
  }
}

/** Por id: sólo PUBLICA. Por token: PUBLICA o ENLACE. Nunca una retirada. */
function buscarVisible(a: { id: string } | { token: string }) {
  const where =
    "id" in a
      ? { id: a.id, visibilidad: "PUBLICA", retiradaAt: null }
      : { token: a.token, visibilidad: { in: [...VISIBILIDADES] }, retiradaAt: null };
  return prisma.docenteBibliotecaVersion.findFirst({ where });
}

// ── Publicar ────────────────────────────────────────────────────────────────────────────────

export async function publicarVersion(
  workspaceId: string,
  userId: number,
  a: {
    planificacionId: string;
    autorNombre: string;
    visibilidad: "PUBLICA" | "ENLACE";
    descripcion: string | null;
    archivosConfirmados: string[];
    mantenerAnteriores: boolean;
  },
): Promise<{ id: string; numero: number; token: string }> {
  const autorNombre = a.autorNombre.trim();
  if (!autorNombre) throw new Error("Falta el nombre de autor.");
  if (!(VISIBILIDADES as readonly string[]).includes(a.visibilidad)) throw new Error("La visibilidad no es válida.");

  // Sólo trae lo de este espacio, y ya sin las subidas sin confirmar.
  const plan = (await obtenerPlanificacion(workspaceId, a.planificacionId)) ?? noExiste();
  const unidades = [...plan.unidades].sort((x, y) => x.orden - y.orden);
  const clases = unidades.flatMap((u) => [...u.clases].sort((x, y) => x.orden - y.orden));

  // Los archivos que la autora confirmó como propios, numerados en el mismo orden en que aparecen.
  const versionId = randomUUID();
  const pedidos = new Set(a.archivosConfirmados);
  const confirmados = new Map<string, string>();
  const copias: { origen: string; destino: string }[] = [];
  for (const c of clases) {
    for (const m of [...c.materiales].sort((x, y) => x.orden - y.orden)) {
      if (m.tipo !== "ARCHIVO" || !pedidos.has(m.id) || !esMaterialListo(m) || !m.clave || !m.mime || !m.nombreArchivo) continue;
      const destino = claveMaterialBiblioteca(versionId, copias.length + 1, m.mime);
      confirmados.set(m.id, destino);
      copias.push({ origen: m.clave, destino });
    }
  }

  const ahora = new Date();
  const contenido = armarContenidoVersion({ unidades, clases }, confirmados, { userId, at: ahora });

  // Primero los archivos: la versión no existe hasta que todos están en su lugar.
  const hechas: string[] = [];
  try {
    for (const c of copias) {
      await copiarMaterial(c.origen, c.destino);
      hechas.push(c.destino);
    }
  } catch (err) {
    console.error("[biblioteca] falló la copia de un archivo al publicar", err);
    await borrarArchivosSinFrenar(hechas);
    throw new Error("No se pudieron copiar los archivos para publicar. Probá de nuevo.");
  }

  const token = generarTokenEnlace();
  try {
    const numero = await prisma.$transaction(async (tx: Tx) => {
      const ultima = await tx.docenteBibliotecaVersion.findFirst({
        where: { planificacionId: plan.id },
        orderBy: { numero: "desc" },
      });
      const numero = (ultima?.numero ?? 0) + 1;
      if (!a.mantenerAnteriores) {
        await tx.docenteBibliotecaVersion.updateMany({
          where: { planificacionId: plan.id, visibilidad: "PUBLICA", retiradaAt: null },
          data: { retiradaAt: ahora, retiradaPorUserId: userId },
        });
      }
      await tx.docenteBibliotecaVersion.create({
        data: {
          id: versionId,
          planificacionId: plan.id,
          workspaceId,
          numero,
          titulo: plan.titulo,
          materia: plan.materia,
          anio: plan.anio,
          nivel: plan.nivel,
          descripcion: texto(a.descripcion),
          autorNombre,
          visibilidad: a.visibilidad,
          token,
          contenido: contenido as unknown as Prisma.InputJsonValue,
          cantidadUnidades: contenido.unidades.length,
          cantidadClases: contenido.unidades.reduce((s, u) => s + u.clases.length, 0),
          publicadaAt: ahora,
        },
      });
      return numero;
    });
    return { id: versionId, numero, token };
  } catch (err) {
    console.error("[biblioteca] no se pudo guardar la versión", err);
    await borrarArchivosSinFrenar(hechas);
    throw new Error("No se pudo publicar. Probá de nuevo.");
  }
}

export async function versionesDeMiPlanificacion(workspaceId: string, planificacionId: string) {
  const filas = await prisma.docenteBibliotecaVersion.findMany({
    where: { workspaceId, planificacionId },
    orderBy: { numero: "desc" },
  });
  return filas.map((v) => ({
    id: v.id,
    numero: v.numero,
    visibilidad: v.visibilidad,
    token: v.token,
    publicadaAt: v.publicadaAt,
    retiradaAt: v.retiradaAt ?? null,
    copias: v.copias,
  }));
}

/**
 * Todo lo que publicó este espacio, también lo de planificaciones ya borradas (quedan con
 * `planificacionId` en null): así la autora siempre puede retirarlo. Primero las vigentes, después
 * las retiradas; dentro de cada grupo, la más nueva primero.
 */
export async function versionesDeMiEspacio(workspaceId: string) {
  const filas = await prisma.docenteBibliotecaVersion.findMany({
    where: { workspaceId },
    orderBy: { publicadaAt: "desc" },
  });
  const vigentes = filas.filter((v) => !v.retiradaAt);
  const retiradas = filas.filter((v) => v.retiradaAt);
  return [...vigentes, ...retiradas].map((v) => ({
    id: v.id,
    titulo: v.titulo,
    numero: v.numero,
    visibilidad: v.visibilidad,
    token: v.token,
    publicadaAt: v.publicadaAt,
    retiradaAt: v.retiradaAt ?? null,
    copias: v.copias,
    planificacionId: v.planificacionId ?? null,
  }));
}

// ── Buscar y ver ────────────────────────────────────────────────────────────────────────────

export async function buscarEnBiblioteca(f: {
  materia?: string;
  anio?: string;
  nivel?: string;
  texto?: string;
  pagina?: number;
}): Promise<{ total: number; fichas: FichaVersion[] }> {
  const materia = texto(f.materia);
  const anio = texto(f.anio);
  const nivel = texto(f.nivel);
  const buscado = texto(f.texto);
  const where: Prisma.DocenteBibliotecaVersionWhereInput = {
    visibilidad: "PUBLICA",
    retiradaAt: null,
    ...(materia ? { materia: { equals: materia, mode: "insensitive" } } : {}),
    ...(anio ? { anio } : {}),
    ...(nivel ? { nivel } : {}),
    ...(buscado
      ? {
          OR: [
            { titulo: { contains: buscado, mode: "insensitive" } },
            { materia: { contains: buscado, mode: "insensitive" } },
            { descripcion: { contains: buscado, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const pagina = Math.max(1, Math.trunc(Number(f.pagina) || 1));
  const [total, filas] = await Promise.all([
    prisma.docenteBibliotecaVersion.count({ where }),
    prisma.docenteBibliotecaVersion.findMany({
      where,
      orderBy: { publicadaAt: "desc" },
      skip: (pagina - 1) * POR_PAGINA,
      take: POR_PAGINA,
    }),
  ]);
  return { total, fichas: filas.map(ficha) };
}

/**
 * `esDeMiEspacio` se calcula acá (con el espacio de quien mira) para no tener que mandar el
 * `workspaceId` de la versión a ninguna pantalla.
 */
export async function verVersion(
  a: { id: string } | { token: string },
  workspaceId?: string,
): Promise<
  (FichaVersion & { descripcion: string | null; contenido: ContenidoVersion; visibilidad: string; esDeMiEspacio: boolean }) | null
> {
  const v = await buscarVisible(a);
  if (!v) return null;
  return {
    ...ficha(v),
    descripcion: v.descripcion,
    contenido: contenidoDe(v),
    visibilidad: v.visibilidad,
    esDeMiEspacio: !!workspaceId && v.workspaceId === workspaceId,
  };
}

function archivosDe(contenido: ContenidoVersion): Extract<MaterialPublicado, { tipo: "ARCHIVO" }>[] {
  return contenido.unidades.flatMap((u) =>
    u.clases.flatMap((c) => c.materiales.filter((m): m is Extract<MaterialPublicado, { tipo: "ARCHIVO" }> => m.tipo === "ARCHIVO")),
  );
}

/** Enlace firmado de vista, sólo si la clave figura en el contenido de esa versión no retirada. */
export async function urlArchivoDeVersion(versionId: string, clave: string): Promise<string | null> {
  const v = await prisma.docenteBibliotecaVersion.findFirst({ where: { id: versionId, retiradaAt: null } });
  if (!v) return null;
  const archivo = archivosDe(contenidoDe(v)).find((m) => m.clave === clave);
  return archivo ? urlVistaMaterial(archivo.clave, archivo.nombreArchivo) : null;
}

// ── Copiar ──────────────────────────────────────────────────────────────────────────────────

/**
 * Crea una planificación nueva en `workspaceId` a partir de la versión (sin notas privadas). Los
 * archivos se copian desde la biblioteca a claves del plan nuevo; si alguno ya no está, ese
 * material queda como referencia por nombre. Cualquier otro error deshace todo.
 */
export async function copiarVersion(workspaceId: string, a: { id: string } | { token: string }): Promise<string> {
  const v = (await buscarVisible(a)) ?? noExiste();
  const contenido = contenidoDe(v);
  const unidades = contenido.unidades.length > 0 ? contenido.unidades : [{ titulo: "Unidad 1", descripcion: null, clases: [] }];

  type Copia = { origen: string; destino: string; materialId: string; referencia: string };
  const { nuevoId, copias } = await prisma.$transaction(
    async (tx: Tx) => {
      const plan = await tx.docentePlanificacion.create({
        data: {
          workspaceId,
          titulo: v.titulo,
          materia: v.materia,
          anio: v.anio,
          nivel: v.nivel,
          descripcion: v.descripcion,
          copiadaDeVersionId: v.id,
        },
      });
      const copias: Copia[] = [];
      for (const [i, u] of unidades.entries()) {
        const unidad = await tx.docentePlanUnidad.create({
          data: { planificacionId: plan.id, orden: i, titulo: u.titulo, descripcion: u.descripcion },
        });
        for (const [j, c] of u.clases.entries()) {
          const clase = await tx.docentePlanClase.create({
            data: {
              planificacionId: plan.id,
              unidadId: unidad.id,
              orden: j,
              titulo: c.titulo,
              temas: c.temas,
              tarea: c.tarea,
              paraTraer: c.paraTraer ?? null,
              tpModelo: c.tpModelo ? (c.tpModelo as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
              notasPrivadas: null,
            },
          });
          for (const [k, m] of c.materiales.entries()) {
            const base = { claseId: clase.id, orden: k, titulo: m.titulo };
            if (m.tipo === "ENLACE") {
              await tx.docentePlanMaterial.create({ data: { ...base, tipo: "ENLACE", url: m.url } });
            } else if (m.tipo === "REFERENCIA") {
              await tx.docentePlanMaterial.create({ data: { ...base, tipo: "REFERENCIA", referencia: m.referencia } });
            } else {
              const nuevo = await tx.docentePlanMaterial.create({
                data: { ...base, tipo: "ARCHIVO", nombreArchivo: m.nombreArchivo, mime: m.mime, tamano: m.tamano },
              });
              const destino = claveMaterialPlan(plan.id, nuevo.id, m.mime);
              await tx.docentePlanMaterial.update({ where: { id: nuevo.id }, data: { clave: destino } });
              copias.push({ origen: m.clave, destino, materialId: nuevo.id, referencia: m.nombreArchivo || m.titulo });
            }
          }
        }
      }
      return { nuevoId: plan.id, copias };
    },
    { timeout: 60_000 },
  );

  const hechas: string[] = [];
  try {
    for (const c of copias) {
      try {
        await copiarMaterial(c.origen, c.destino);
        hechas.push(c.destino);
      } catch (err) {
        if (!esArchivoInexistente(err)) throw err;
        console.error("[biblioteca] falta el archivo en la biblioteca; queda como referencia", c.origen);
        await prisma.docentePlanMaterial.update({
          where: { id: c.materialId },
          data: { tipo: "REFERENCIA", referencia: c.referencia, clave: null, mime: null, tamano: null, nombreArchivo: null },
        });
      }
    }
  } catch (err) {
    console.error("[biblioteca] falló la copia de un archivo; se deshace", err);
    await prisma.docentePlanificacion.delete({ where: { id: nuevoId } });
    await borrarArchivosSinFrenar(hechas);
    throw new Error("No se pudieron copiar los archivos. Probá de nuevo.");
  }

  await prisma.docenteBibliotecaVersion.update({ where: { id: v.id }, data: { copias: { increment: 1 } } });
  return nuevoId;
}

// ── Retirar ─────────────────────────────────────────────────────────────────────────────────

/** La autora (mismo espacio) o un superadministrador. Retirar una ya retirada no cambia nada. */
export async function retirarVersion(
  workspaceId: string,
  user: { id: number; globalRole: string },
  versionId: string,
): Promise<void> {
  const v = (await prisma.docenteBibliotecaVersion.findFirst({ where: { id: versionId } })) ?? noExiste();
  if (v.workspaceId !== workspaceId && user.globalRole !== "SUPER_ADMIN") throw new Error("NO_PERMITIDO");
  await prisma.docenteBibliotecaVersion.updateMany({
    where: { id: v.id, retiradaAt: null },
    data: { retiradaAt: new Date(), retiradaPorUserId: user.id },
  });
}
