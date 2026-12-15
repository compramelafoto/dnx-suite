import "server-only";
import { prisma } from "@repo/db";
import { aFecha, nombreDeCurso } from "./servidor";
import { fechaArgentina } from "./asistencia";
import { obtenerPlanificacion, type PlanCompleto } from "./plan-servidor";
import { ESTADOS_AVANCE, proximaClase, type EstadoAvance } from "./planificacion";

/**
 * Avance de cada curso sobre su planificación: qué clase del plan se dio en cada día del registro
 * y el libro de temas que sale de eso. Toda función recibe el `workspaceId` del contexto y filtra
 * por él.
 *
 * El avance es siempre del curso: dos cursos con la misma planificación llevan cada uno el suyo.
 * Cada marca guarda una copia del número, el título y los temas de la clase del plan, así el libro
 * de temas no cambia si después la clase se edita, se mueve o se borra.
 */

type ClaseDelPlan = PlanCompleto["unidades"][number]["clases"][number];

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

const fechaIso = (d: Date) => d.toISOString().slice(0, 10);

function texto(v: string | null | undefined): string | null {
  const t = v?.trim();
  return t ? t : null;
}

function esEstadoAvance(v: unknown): v is EstadoAvance {
  return (ESTADOS_AVANCE as readonly unknown[]).includes(v);
}

async function cursoDelEspacio(workspaceId: string, cursoId: string) {
  return prisma.docenteCurso.findFirst({ where: { id: cursoId, workspaceId } });
}

/** Las clases del plan enganchado al curso, en orden; `null` si el curso no sigue ninguna. */
async function planDelCurso(workspaceId: string, planificacionId: string | null) {
  if (!planificacionId) return null;
  const plan = await obtenerPlanificacion(workspaceId, planificacionId);
  if (!plan) return null;
  return { ...plan, clases: plan.unidades.flatMap((u) => u.clases) };
}

/** Clases del plan dadas (con alguna marca COMPLETA o SALTEADA en este curso). */
function clasesDadas(avances: { planClaseId: string | null; estado: string }[]): Set<string> {
  return new Set(avances.filter((a) => a.planClaseId && a.estado !== "PARCIAL").map((a) => a.planClaseId as string));
}

export async function claseDelDia(workspaceId: string, cursoId: string, fecha: string) {
  if (!FECHA.test(fecha)) return null;
  const curso = await cursoDelEspacio(workspaceId, cursoId);
  if (!curso) return null;
  const [plan, avances, clase] = await Promise.all([
    planDelCurso(workspaceId, curso.planificacionId),
    prisma.docenteAvance.findMany({ where: { cursoId }, orderBy: { createdAt: "asc" } }),
    prisma.docenteClase.findFirst({ where: { cursoId, fecha: aFecha(fecha) } }),
  ]);
  const clases: ClaseDelPlan[] = plan?.clases ?? [];
  const delPlan = new Set(clases.map((c) => c.id));
  const dadas = clasesDadas(avances);
  return {
    curso: { id: curso.id, nombre: nombreDeCurso(curso), planificacionId: curso.planificacionId, archivado: Boolean(curso.archivadoAt) },
    sinClase: clase?.estado === "SIN_CLASE" ? { motivo: clase.motivo } : null,
    proxima: proximaClase(clases, avances.map((a) => ({ planClaseId: a.planClaseId, estado: a.estado as EstadoAvance }))),
    marcadasHoy: clase
      ? avances
          .filter((a) => a.claseId === clase.id)
          .map((a) => ({ id: a.id, numero: a.numero, titulo: a.titulo, estado: a.estado as EstadoAvance, nota: a.nota }))
      : [],
    avance: { dadas: [...dadas].filter((id) => delPlan.has(id)).length, total: clases.length },
  };
}

export async function marcarClase(
  workspaceId: string,
  a: { cursoId: string; planClaseId: string; fecha: string; estado: EstadoAvance; nota: string | null },
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!FECHA.test(a.fecha)) return { ok: false, error: "La fecha no es válida." };
  // Se compara como texto «AAAA-MM-DD» contra hoy en Argentina.
  if (a.fecha > fechaArgentina()) return { ok: false, error: "No se puede marcar una clase de una fecha futura." };
  if (!esEstadoAvance(a.estado)) return { ok: false, error: "Elegí si la clase se dio completa, a medias o se salteó." };
  const curso = await cursoDelEspacio(workspaceId, a.cursoId);
  if (!curso) return { ok: false, error: "Ese curso ya no existe." };
  if (curso.archivadoAt) return { ok: false, error: "El curso está archivado." };
  const plan = await planDelCurso(workspaceId, curso.planificacionId);
  const delPlan = plan?.clases.find((c) => c.id === a.planClaseId);
  if (!delPlan) return { ok: false, error: "Esa clase no es de la planificación que sigue el curso." };

  const fecha = aFecha(a.fecha);
  return prisma.$transaction(async (tx) => {
    // Si el día no estaba cargado, queda como clase dictada; si ya estaba, no se toca.
    const clase = await tx.docenteClase.upsert({
      where: { cursoId_fecha: { cursoId: curso.id, fecha } },
      create: { cursoId: curso.id, fecha, estado: "DICTADA" },
      update: {},
    });
    if (clase.estado === "SIN_CLASE") return { ok: false as const, error: "Ese día está cargado sin clase." };
    await tx.docenteAvance.create({
      data: {
        cursoId: curso.id,
        claseId: clase.id,
        planClaseId: delPlan.id,
        estado: a.estado,
        nota: texto(a.nota),
        numero: delPlan.numero,
        titulo: delPlan.titulo,
        temas: delPlan.temas,
      },
    });
    return { ok: true as const };
  });
}

/** Borra una marca. Tira `NO_EXISTE` si no es del espacio y `ARCHIVADO` si el curso está archivado. */
export async function deshacerMarca(workspaceId: string, avanceId: string): Promise<void> {
  const avance = await prisma.docenteAvance.findFirst({ where: { id: avanceId, curso: { workspaceId } } });
  if (!avance) throw new Error("NO_EXISTE");
  const curso = await cursoDelEspacio(workspaceId, avance.cursoId);
  if (!curso) throw new Error("NO_EXISTE");
  if (curso.archivadoAt) throw new Error("ARCHIVADO");
  await prisma.docenteAvance.delete({ where: { id: avance.id } });
}

export async function libroDeTemas(workspaceId: string, cursoId: string) {
  const curso = await cursoDelEspacio(workspaceId, cursoId);
  if (!curso) return null;
  const [escuela, plan, clases, avances] = await Promise.all([
    prisma.docenteEscuela.findFirst({ where: { id: curso.escuelaId, workspaceId } }),
    planDelCurso(workspaceId, curso.planificacionId),
    prisma.docenteClase.findMany({ where: { cursoId }, orderBy: { fecha: "asc" } }),
    prisma.docenteAvance.findMany({ where: { cursoId }, orderBy: { createdAt: "asc" } }),
  ]);
  const dadas = clasesDadas(avances);
  const contar = (ids: string[]) => ({ dadas: ids.filter((id) => dadas.has(id)).length, total: ids.length });
  return {
    curso: {
      id: curso.id,
      nombre: nombreDeCurso(curso),
      escuela: escuela ? [escuela.nombre, escuela.numero].filter(Boolean).join(" N.° ") : "",
      cicloLectivo: curso.cicloLectivo,
      planificacion: plan?.titulo ?? null,
    },
    filas: clases.map((k) => ({
      fecha: fechaIso(k.fecha),
      sinClase: k.estado === "SIN_CLASE" ? { motivo: k.motivo } : null,
      marcas: avances
        .filter((a) => a.claseId === k.id)
        .map((a) => ({ numero: a.numero, titulo: a.titulo, temas: a.temas, estado: a.estado as EstadoAvance, nota: a.nota })),
    })),
    avance: {
      ...contar((plan?.clases ?? []).map((c) => c.id)),
      porUnidad: (plan?.unidades ?? []).map((u) => ({ titulo: u.titulo, ...contar(u.clases.map((c) => c.id)) })),
    },
  };
}
