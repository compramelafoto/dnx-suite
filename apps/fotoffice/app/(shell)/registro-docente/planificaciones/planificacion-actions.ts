"use server";

import { revalidatePath } from "next/cache";
import { contextoRegistro, type CtxRegistro } from "@/lib/registro-docente/contexto";
import * as P from "@/lib/registro-docente/plan-servidor";
import { mensajeDeErrorPlan } from "@/lib/registro-docente/plan-errores";
import type { DestinoMaterial, TpModelo } from "@/lib/registro-docente/planificacion";

/**
 * Acciones de las pantallas de planificación. Todas piden permiso de edición del Registro docente,
 * trabajan sobre el espacio activo y devuelven `{ ok: false, error }` con un texto para la
 * pantalla: los códigos internos (NO_EXISTE, ULTIMA_UNIDAD) nunca llegan al docente.
 */

export type Resultado = { ok: true } | { ok: false; error: string };
export type ResultadoConId = { ok: true; id: string } | { ok: false; error: string };

const LISTA = "/registro-docente/planificaciones";
const SIN_PERMISO = { ok: false as const, error: "No tenés permiso para cambiar la planificación." };

const rutaPlan = (pid: string) => `${LISTA}/${pid}`;
const rutaClase = (pid: string, cid: string) => `${LISTA}/${pid}/clases/${cid}`;
/** El material de una clase se ve en su página; el de una unidad, en la planificación. */
const rutasDeMaterial = (pid: string, destino: DestinoMaterial) =>
  "claseId" in destino ? [rutaPlan(pid), rutaClase(pid, destino.claseId)] : [rutaPlan(pid)];

/** Corre `fn` con el contexto de edición; traduce cualquier error a un mensaje para la pantalla. */
async function conPermiso<T extends { ok: boolean }>(fn: (ctx: CtxRegistro) => Promise<T>): Promise<T | { ok: false; error: string }> {
  const ctx = await contextoRegistro("MANAGE");
  if (!ctx) return SIN_PERMISO;
  try {
    return await fn(ctx);
  } catch (err) {
    console.error("[planificacion-actions]", err);
    return { ok: false, error: mensajeDeErrorPlan(err) };
  }
}

function refrescar(...rutas: string[]) {
  for (const r of rutas) revalidatePath(r);
}

// ── Planificación ───────────────────────────────────────────────────────────────────────────

export async function crearPlanificacionAction(d: P.DatosPlanificacion): Promise<ResultadoConId> {
  return conPermiso(async (ctx) => {
    const id = await P.crearPlanificacion(ctx.workspaceId, d);
    refrescar(LISTA);
    return { ok: true as const, id };
  });
}

export async function editarPlanificacionAction(pid: string, d: P.DatosPlanificacion): Promise<Resultado> {
  return conPermiso(async (ctx) => {
    await P.editarPlanificacion(ctx.workspaceId, pid, d);
    refrescar(LISTA, rutaPlan(pid));
    return { ok: true as const };
  });
}

export async function borrarPlanificacionAction(pid: string): Promise<Resultado> {
  return conPermiso(async (ctx) => {
    await P.borrarPlanificacion(ctx.workspaceId, pid);
    refrescar(LISTA);
    return { ok: true as const };
  });
}

export async function copiarPlanificacionAction(pid: string, titulo: string): Promise<ResultadoConId> {
  return conPermiso(async (ctx) => {
    const id = await P.copiarPlanificacion(ctx.workspaceId, pid, titulo);
    refrescar(LISTA);
    return { ok: true as const, id };
  });
}

/** `planificacionId` null deja el curso sin planificación. */
export async function engancharCursoAction(cursoId: string, planificacionId: string | null): Promise<Resultado> {
  return conPermiso(async (ctx) => {
    await P.engancharCurso(ctx.workspaceId, cursoId, planificacionId);
    refrescar(`/registro-docente/cursos/${cursoId}`, LISTA);
    return { ok: true as const };
  });
}

// ── Unidades ────────────────────────────────────────────────────────────────────────────────

export async function guardarUnidadAction(
  pid: string,
  d: { id?: string; titulo: string; descripcion: string | null },
): Promise<ResultadoConId> {
  return conPermiso(async (ctx) => {
    const id = await P.guardarUnidad(ctx.workspaceId, pid, d);
    refrescar(rutaPlan(pid));
    return { ok: true as const, id };
  });
}

export async function borrarUnidadAction(pid: string, unidadId: string): Promise<Resultado> {
  return conPermiso(async (ctx) => {
    await P.borrarUnidad(ctx.workspaceId, unidadId);
    refrescar(LISTA, rutaPlan(pid));
    return { ok: true as const };
  });
}

export async function moverUnidadAction(pid: string, unidadId: string, posicion: number): Promise<Resultado> {
  return conPermiso(async (ctx) => {
    await P.moverUnidad(ctx.workspaceId, unidadId, posicion);
    refrescar(rutaPlan(pid));
    return { ok: true as const };
  });
}

// ── Clases ──────────────────────────────────────────────────────────────────────────────────

export type DatosClase = { titulo: string; temas: string; tarea: string | null; paraTraer: string | null; tpModelo: TpModelo | null; notasPrivadas: string | null };

/** Clase nueva al final de la unidad, sólo con el título; el resto se completa en su pantalla. */
export async function agregarClaseAction(pid: string, unidadId: string, titulo: string): Promise<ResultadoConId> {
  return conPermiso(async (ctx) => {
    const id = await P.guardarClase(ctx.workspaceId, unidadId, { titulo, temas: "", tarea: null, paraTraer: null, tpModelo: null, notasPrivadas: null });
    refrescar(LISTA, rutaPlan(pid));
    return { ok: true as const, id };
  });
}

export async function guardarClaseAction(pid: string, unidadId: string, claseId: string, d: DatosClase): Promise<Resultado> {
  return conPermiso(async (ctx) => {
    await P.guardarClase(ctx.workspaceId, unidadId, { id: claseId, ...d });
    refrescar(rutaPlan(pid), rutaClase(pid, claseId));
    return { ok: true as const };
  });
}

export async function duplicarClaseAction(pid: string, claseId: string): Promise<ResultadoConId> {
  return conPermiso(async (ctx) => {
    const id = await P.duplicarClase(ctx.workspaceId, claseId);
    refrescar(LISTA, rutaPlan(pid));
    return { ok: true as const, id };
  });
}

export async function borrarClaseAction(pid: string, claseId: string): Promise<Resultado> {
  return conPermiso(async (ctx) => {
    await P.borrarClase(ctx.workspaceId, claseId);
    refrescar(LISTA, rutaPlan(pid));
    return { ok: true as const };
  });
}

export async function moverClaseAction(pid: string, claseId: string, destino: { unidadId: string; posicion: number }): Promise<Resultado> {
  return conPermiso(async (ctx) => {
    await P.moverClase(ctx.workspaceId, claseId, destino);
    refrescar(rutaPlan(pid), rutaClase(pid, claseId));
    return { ok: true as const };
  });
}

// ── Material ────────────────────────────────────────────────────────────────────────────────

/** Primer paso de la subida directa: devuelve la URL firmada a la que el navegador manda el archivo. */
export async function pedirSubidaMaterialAction(
  destino: DestinoMaterial,
  a: { nombreArchivo: string; mime: string; tamano: number; titulo: string },
): Promise<{ ok: true; materialId: string; url: string } | { ok: false; error: string }> {
  return conPermiso((ctx) => P.pedirSubidaMaterial(ctx.workspaceId, destino, a));
}

/** Último paso: el servidor mira que el archivo haya llegado y lo deja visible. */
export async function confirmarSubidaMaterialAction(pid: string, destino: DestinoMaterial, materialId: string): Promise<Resultado> {
  return conPermiso(async (ctx) => {
    const r = await P.confirmarSubidaMaterial(ctx.workspaceId, materialId);
    refrescar(...rutasDeMaterial(pid, destino));
    return r;
  });
}

export async function agregarMaterialTextoAction(
  pid: string,
  destino: DestinoMaterial,
  d: { tipo: "ENLACE" | "REFERENCIA"; titulo: string; url?: string; referencia?: string },
): Promise<Resultado> {
  return conPermiso(async (ctx) => {
    const r = await P.agregarMaterialTexto(ctx.workspaceId, destino, d);
    if (!r.ok) return r;
    refrescar(...rutasDeMaterial(pid, destino));
    return { ok: true as const };
  });
}

export async function borrarMaterialAction(pid: string, destino: DestinoMaterial, materialId: string): Promise<Resultado> {
  return conPermiso(async (ctx) => {
    await P.borrarMaterial(ctx.workspaceId, materialId);
    refrescar(...rutasDeMaterial(pid, destino));
    return { ok: true as const };
  });
}
