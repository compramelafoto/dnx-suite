import "server-only";
import { prisma } from "@repo/db";
import { datosDeLaDocente } from "./cuentas-servidor";
import { entradaDesdePlan, cuadernilloListo, type ResultadoCuadernillo } from "./cuadernillo-servidor";
import { urlVistaMaterial } from "./plan-almacen";
import { obtenerPlanificacion } from "./plan-servidor";
import { esMaterialListo, numerarClases, proximaClase, validarUrl, type EstadoAvance } from "./planificacion";

/**
 * Lo que el estudiante lee de la planificación de su curso: el aviso de qué traer a la próxima clase
 * y el material de estudio. El estudiante SIEMPRE sale de la sesión (`userId`): un vínculo válido es un
 * `DocenteEstudiante` con ese `userId` y sin baja, en un curso sin archivar y con planificación. Todo lo
 * que sale se arma campo por campo: nunca viajan `notasPrivadas`, `tpModelo`, DNI, reglas ni datos ajenos.
 */

export type AvisoParaTraer = { cursoId: string; numero: number; titulo: string; paraTraer: string };

export type MaterialDelCurso = {
  cursoId: string;
  curso: string;
  escuela: string;
  docente: string;
  unidades: {
    titulo: string;
    clases: {
      id: string;
      numero: number;
      titulo: string;
      temas: string;
      tarea: string | null;
      paraTraer: string | null;
      materiales: (
        | { id: string; tipo: "ARCHIVO"; titulo: string; nombreArchivo: string; tamano: number }
        | { id: string; tipo: "ENLACE"; titulo: string; url: string }
        | { id: string; tipo: "REFERENCIA"; titulo: string; referencia: string }
      )[];
    }[];
  }[];
};

/** Cursos vigentes del estudiante que siguen una planificación (3 consultas como máximo, sin bucles). */
async function cursosVinculados(userId: number, cursoId?: string) {
  const estudiantes = await prisma.docenteEstudiante.findMany({
    where: { userId, bajaAt: null, ...(cursoId ? { cursoId } : {}) },
    select: { workspaceId: true, cursoId: true },
  });
  if (estudiantes.length === 0) return [];
  const cursos = await prisma.docenteCurso.findMany({
    where: { id: { in: estudiantes.map((e) => e.cursoId) }, archivadoAt: null, planificacionId: { not: null } },
    select: { id: true, workspaceId: true, planificacionId: true, materia: true, cicloLectivo: true },
  });
  const espacioDe = new Map(estudiantes.map((e) => [e.cursoId, e.workspaceId]));
  const vigentes: { id: string; workspaceId: string; planificacionId: string; materia: string; cicloLectivo: number }[] = [];
  for (const c of cursos) {
    // El espacio del curso tiene que ser el del vínculo.
    if (c.planificacionId && espacioDe.get(c.id) === c.workspaceId) {
      vigentes.push({ id: c.id, workspaceId: c.workspaceId, planificacionId: c.planificacionId, materia: c.materia, cicloLectivo: c.cicloLectivo });
    }
  }
  return vigentes;
}

/** Ids de los cursos vigentes del estudiante que siguen una planificación (para mostrar «Material de estudio»). */
export async function cursosConPlanificacion(userId: number): Promise<Set<string>> {
  return new Set((await cursosVinculados(userId)).map((c) => c.id));
}

export async function avisosParaTraer(userId: number): Promise<Map<string, AvisoParaTraer>> {
  const avisos = new Map<string, AvisoParaTraer>();
  const cursos = await cursosVinculados(userId);
  if (cursos.length === 0) return avisos;
  const planIds = [...new Set(cursos.map((c) => c.planificacionId))];
  const [unidades, clases, avances] = await Promise.all([
    prisma.docentePlanUnidad.findMany({ where: { planificacionId: { in: planIds } }, select: { id: true, planificacionId: true, orden: true }, orderBy: [{ orden: "asc" }, { id: "asc" }] }),
    prisma.docentePlanClase.findMany({
      where: { planificacionId: { in: planIds } },
      select: { id: true, planificacionId: true, unidadId: true, orden: true, titulo: true, paraTraer: true },
      orderBy: [{ orden: "asc" }, { id: "asc" }],
    }),
    prisma.docenteAvance.findMany({ where: { cursoId: { in: cursos.map((c) => c.id) } }, select: { cursoId: true, planClaseId: true, estado: true } }),
  ]);
  for (const curso of cursos) {
    const numeradas = numerarClases(
      unidades.filter((u) => u.planificacionId === curso.planificacionId),
      clases.filter((c) => c.planificacionId === curso.planificacionId),
    );
    const propios = avances.filter((a) => a.cursoId === curso.id).map((a) => ({ planClaseId: a.planClaseId, estado: a.estado as EstadoAvance }));
    const proxima = proximaClase(numeradas, propios);
    const paraTraer = proxima?.paraTraer?.trim();
    if (proxima && paraTraer) avisos.set(curso.id, { cursoId: curso.id, numero: proxima.numero, titulo: proxima.titulo, paraTraer });
  }
  return avisos;
}

export async function materialDelCursoParaCuenta(userId: number, cursoId: string): Promise<MaterialDelCurso | null> {
  const [curso] = await cursosVinculados(userId, cursoId);
  if (!curso) return null;
  const [datos, plan] = await Promise.all([datosDeLaDocente(curso.workspaceId, curso.id), obtenerPlanificacion(curso.workspaceId, curso.planificacionId)]);
  if (!datos || !plan) return null;
  return {
    cursoId: curso.id,
    curso: datos.curso,
    escuela: datos.escuela,
    docente: datos.docente,
    unidades: plan.unidades.map((u) => ({
      titulo: u.titulo,
      clases: u.clases.map((c) => ({
        id: c.id,
        numero: c.numero,
        titulo: c.titulo,
        temas: c.temas,
        tarea: c.tarea,
        paraTraer: c.paraTraer,
        materiales: c.materiales.flatMap((m): MaterialDelCurso["unidades"][number]["clases"][number]["materiales"] => {
          if (!esMaterialListo(m)) return [];
          if (m.tipo === "ARCHIVO") {
            return m.tamano !== null ? [{ id: m.id, tipo: "ARCHIVO", titulo: m.titulo, nombreArchivo: m.nombreArchivo ?? m.titulo, tamano: m.tamano }] : [];
          }
          if (m.tipo === "ENLACE") return m.url && validarUrl(m.url) ? [{ id: m.id, tipo: "ENLACE", titulo: m.titulo, url: m.url }] : [];
          return [{ id: m.id, tipo: "REFERENCIA", titulo: m.titulo, referencia: m.referencia ?? m.titulo }];
        }),
      })),
    })),
  };
}

/** ARCHIVO: enlace firmado de vista; ENLACE: su URL. `null` si el material no es de un curso vigente del estudiante. */
export async function urlMaterialParaCuenta(userId: number, materialId: string): Promise<string | null> {
  const m = await prisma.docentePlanMaterial.findFirst({ where: { id: materialId } });
  if (!m || !esMaterialListo(m)) return null;
  // El material puede ser de una clase o de una unidad entera: las dos llevan a su planificación.
  const clase = m.claseId
    ? await prisma.docentePlanClase.findFirst({ where: { id: m.claseId }, select: { planificacionId: true } })
    : m.unidadId
      ? await prisma.docentePlanUnidad.findFirst({ where: { id: m.unidadId }, select: { planificacionId: true } })
      : null;
  if (!clase) return null;
  const cursos = await cursosVinculados(userId);
  const curso = cursos.find((c) => c.planificacionId === clase.planificacionId);
  if (!curso) return null;
  // La planificación tiene que ser del mismo espacio que el curso (como en obtenerPlanificacion).
  const plan = await prisma.docentePlanificacion.findFirst({ where: { id: clase.planificacionId, workspaceId: curso.workspaceId }, select: { id: true } });
  if (!plan) return null;
  if (m.tipo === "ARCHIVO" && m.clave) return urlVistaMaterial(m.clave, m.nombreArchivo ?? m.titulo);
  if (m.tipo === "ENLACE" && m.url && validarUrl(m.url)) return m.url;
  return null;
}

const iso = (d: Date) => d.toISOString();

export async function cuadernilloParaCuenta(userId: number, cursoId: string, claseId?: string): Promise<ResultadoCuadernillo> {
  const noExiste: ResultadoCuadernillo = { ok: false, status: 404, error: "No encontramos el cuadernillo" };
  try {
    const [curso] = await cursosVinculados(userId, cursoId);
    if (!curso) return noExiste;
    const planificacionId = curso.planificacionId;
    // Primero la huella y después el contenido (igual que el de la docente).
    const [unidades, clases, datos] = await Promise.all([
      prisma.docentePlanUnidad.findMany({ where: { planificacionId }, select: { id: true, updatedAt: true }, orderBy: { id: "asc" } }),
      prisma.docentePlanClase.findMany({ where: { planificacionId }, select: { id: true, unidadId: true, updatedAt: true }, orderBy: { id: "asc" } }),
      datosDeLaDocente(curso.workspaceId, curso.id),
    ]);
    if (!datos) return noExiste;
    const clasesHuella = claseId ? clases.filter((c) => c.id === claseId) : clases;
    const unidadesHuella = claseId ? unidades.filter((u) => clasesHuella.some((c) => c.unidadId === u.id)) : unidades;
    const materiales = await prisma.docentePlanMaterial.findMany({
      where: { claseId: { in: clasesHuella.map((c) => c.id) } },
      select: { id: true, createdAt: true, orden: true, titulo: true, clave: true, tamano: true, url: true, referencia: true },
      orderBy: { id: "asc" },
    });
    const plan = await obtenerPlanificacion(curso.workspaceId, planificacionId);
    if (!plan) return noExiste;

    const lineas = [datos.curso, datos.escuela, `Prof. ${datos.docente}`, `Ciclo lectivo ${curso.cicloLectivo}`];
    const portada = { titulo: curso.materia, lineas };
    const entrada = entradaDesdePlan(plan, portada, claseId);
    if (!entrada) return noExiste;

    const huella = [
      `curso:${curso.id}`,
      `plan:${plan.id}`,
      ...unidadesHuella.map((u) => `u:${u.id}:${iso(u.updatedAt)}`),
      // El «Clase N» impreso depende de las clases anteriores: va en la huella de la clase suelta.
      ...clasesHuella.map((c) => `c:${c.id}:${iso(c.updatedAt)}${claseId ? `:${entrada.unidades[0].clases[0].numero}` : ""}`),
      ...materiales.map((m) => `m:${m.id}:${iso(m.createdAt)}:${m.orden}:${m.titulo}:${m.clave ?? ""}:${m.tamano ?? ""}:${m.url ?? ""}:${m.referencia ?? ""}`),
      `portada:${portada.titulo}|${lineas.join("|")}`,
      `clase:${claseId ?? "todas"}`,
    ];
    let nombreDescarga = `Cuadernillo - ${curso.materia}.pdf`;
    if (claseId) {
      const c = entrada.unidades[0].clases[0];
      nombreDescarga = `Clase ${c.numero} - ${c.titulo}.pdf`;
    }
    return await cuadernilloListo(curso.workspaceId, entrada, huella, nombreDescarga);
  } catch (err) {
    console.error("[cuadernillo] no se pudo armar para el estudiante", err);
    return { ok: false, status: 500, error: "No pudimos armar el cuadernillo. Probá de nuevo en un rato." };
  }
}

