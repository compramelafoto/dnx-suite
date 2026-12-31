"use server";

import { revalidatePath } from "next/cache";
import { contextoRegistro } from "@/lib/registro-docente/contexto";
import { deshacerMarca, marcarClase } from "@/lib/registro-docente/avance-servidor";
import { mensajeDeErrorPlan } from "@/lib/registro-docente/plan-errores";
import type { EstadoAvance } from "@/lib/registro-docente/planificacion";

/**
 * Acciones de «Clase de hoy»: marcar qué se dio de la planificación y deshacer una marca. Piden
 * permiso de edición del Registro docente y devuelven `{ ok: false, error }` con un texto para la
 * pantalla; los códigos internos nunca llegan al docente.
 */

export type Resultado = { ok: true } | { ok: false; error: string };

const SIN_PERMISO = { ok: false as const, error: "No tenés permiso para cambiar el avance del curso." };

function refrescar(cursoId: string) {
  const base = `/registro-docente/cursos/${cursoId}`;
  revalidatePath(base);
  revalidatePath(`${base}/clase`);
  revalidatePath(`${base}/libro-de-temas`);
}

export async function marcarClaseAction(a: {
  cursoId: string;
  planClaseId: string;
  fecha: string;
  estado: EstadoAvance;
  nota: string | null;
}): Promise<Resultado> {
  const ctx = await contextoRegistro("MANAGE");
  if (!ctx) return SIN_PERMISO;
  try {
    const nota = typeof a.nota === "string" ? a.nota.slice(0, 500) : null;
    const r = await marcarClase(ctx.workspaceId, { ...a, nota });
    if (r.ok) refrescar(a.cursoId);
    return r;
  } catch (err) {
    console.error("[avance-actions] marcar", err);
    return { ok: false, error: mensajeDeErrorPlan(err) };
  }
}

export async function deshacerMarcaAction(cursoId: string, avanceId: string): Promise<Resultado> {
  const ctx = await contextoRegistro("MANAGE");
  if (!ctx) return SIN_PERMISO;
  try {
    await deshacerMarca(ctx.workspaceId, avanceId);
    refrescar(cursoId);
    return { ok: true };
  } catch (err) {
    console.error("[avance-actions] deshacer", err);
    return { ok: false, error: mensajeDeErrorPlan(err) };
  }
}
