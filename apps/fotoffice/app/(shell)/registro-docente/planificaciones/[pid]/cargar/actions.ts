"use server";

import { revalidatePath } from "next/cache";
import { contextoRegistro } from "@/lib/registro-docente/contexto";
import { leerTextoDeClases } from "@/lib/registro-docente/carga-masiva";
import { armarClasesConIa, crearClasesEnLote, pedirSubidaCarga, type ResultadoIaCarga } from "@/lib/registro-docente/carga-masiva-servidor";
import { mensajeDeErrorPlan } from "@/lib/registro-docente/plan-errores";

/** Acciones de «Cargar muchas clases». Piden permiso de edición y traducen cualquier error a un texto. */

const SIN_PERMISO = { ok: false as const, error: "No tenés permiso para cambiar la planificación." };
const LISTA = "/registro-docente/planificaciones";

export async function crearClasesAction(
  pid: string,
  texto: string,
): Promise<{ ok: true; clases: number; unidadesNuevas: number } | { ok: false; error: string }> {
  const ctx = await contextoRegistro("MANAGE");
  if (!ctx) return SIN_PERMISO;
  const lectura = leerTextoDeClases(texto);
  if (!lectura.ok) return lectura;
  try {
    const r = await crearClasesEnLote(ctx.workspaceId, pid, lectura.lote);
    revalidatePath(LISTA);
    revalidatePath(`${LISTA}/${pid}`);
    return { ok: true, ...r };
  } catch (err) {
    console.error("[carga-masiva] crear", err);
    return { ok: false, error: mensajeDeErrorPlan(err) };
  }
}

export async function pedirSubidaCargaAction(
  pid: string,
  a: { mime: string; tamano: number },
): Promise<{ ok: true; clave: string; url: string } | { ok: false; error: string }> {
  const ctx = await contextoRegistro("MANAGE");
  if (!ctx) return SIN_PERMISO;
  try {
    return await pedirSubidaCarga(ctx.workspaceId, pid, a);
  } catch (err) {
    console.error("[carga-masiva] subida", err);
    return { ok: false, error: "No se pudo preparar la subida. Probá de nuevo." };
  }
}

export async function armarConIaAction(
  pid: string,
  d: { texto: string | null; indicaciones: string | null; claves: string[] },
): Promise<ResultadoIaCarga> {
  const ctx = await contextoRegistro("MANAGE");
  if (!ctx) return SIN_PERMISO;
  try {
    return await armarClasesConIa(ctx.workspaceId, pid, d);
  } catch (err) {
    console.error("[carga-masiva] ia", err);
    return { ok: false, error: "La IA no pudo ordenar tu planificación. Probá de nuevo o escribí la lista a mano." };
  }
}
