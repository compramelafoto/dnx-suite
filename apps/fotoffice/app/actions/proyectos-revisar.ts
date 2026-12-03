"use server";

import { revalidatePath } from "next/cache";
import { contextoDeProyectos } from "@/lib/proyectos/contexto";
import { mandarARevisar, resolverRevision } from "@/lib/proyectos/revisar";

const SIN_ACCESO = { ok: false as const, error: "No tenés permiso para hacer esto." };

function revalidarProyectos(): void {
  for (const ruta of ["/proyectos/revisar", "/proyectos/en-curso", "/proyectos/eventos", "/proyectos/diseno", "/proyectos/lista", "/proyectos"]) revalidatePath(ruta);
}

/** Resuelve proyectos de la bandeja «Para revisar»: ya se entregó, sigue pendiente o se canceló. Sin avisos. */
export async function resolverRevisionAction(datos: { ids: string[]; decision: string; fecha?: string }) {
  const ctx = await contextoDeProyectos("operar");
  if (!ctx) return SIN_ACCESO;
  const r = await resolverRevision(ctx, datos?.ids, datos?.decision, datos?.fecha, new Date());
  if (r.ok) revalidarProyectos();
  return r;
}

/** Manda un proyecto a «Para revisar» desde su ficha. */
export async function mandarARevisarAction(proyectoId: string) {
  const ctx = await contextoDeProyectos("operar");
  if (!ctx) return SIN_ACCESO;
  const r = await mandarARevisar(ctx, proyectoId, new Date());
  if (r.ok) {
    revalidarProyectos();
    revalidatePath(`/proyectos/${encodeURIComponent(proyectoId)}`);
  }
  return r;
}
