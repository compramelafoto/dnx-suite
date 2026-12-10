"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireCapacitacionesGestion } from "@/lib/capacitaciones/acceso";
import { esSlugValido } from "@/lib/capacitaciones/catalogo";
import { corregirTarea } from "@/lib/capacitaciones/practica";
import { correccionesDe, guardarCorrecciones, personasDelEspacio, practicaDe } from "@/lib/capacitaciones/respuestas";

/** El dueño corrige una tarea de una persona del equipo: «Bien» o «A mejorar», con comentario. */
export async function corregirTareaAction(formData: FormData): Promise<void> {
  const ctx = await requireCapacitacionesGestion();
  const slug = String(formData.get("slug") ?? "");
  const userId = Number(formData.get("userId"));
  const tareaId = String(formData.get("tareaId") ?? "");
  const estado = String(formData.get("estado") ?? "");
  const comentario = String(formData.get("comentario") ?? "");
  if (!esSlugValido(slug) || !Number.isInteger(userId)) throw new Error("Datos inválidos");
  const personas = await personasDelEspacio(ctx.workspaceId);
  if (!personas.some((p) => p.userId === userId)) throw new Error("Esa persona no es del equipo");
  const practica = await practicaDe(ctx.workspaceId, slug);
  if (!practica) throw new Error("Este material no tiene tareas");
  const actuales = await correccionesDe(ctx.workspaceId, slug, userId);
  const r = corregirTarea(actuales, practica, tareaId, estado, comentario, new Date());
  if (!r.ok) throw new Error(r.error);
  await guardarCorrecciones(ctx.workspaceId, slug, userId, r.valor);
  const ruta = `/capacitaciones/avance/${slug}`;
  revalidatePath(ruta);
  redirect(`${ruta}?persona=${userId}#${tareaId}`);
}
