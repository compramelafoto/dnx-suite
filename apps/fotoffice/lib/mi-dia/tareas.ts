import "server-only";
import { prisma } from "@repo/db";
import { esTareaDeAprobacion } from "@/lib/tarjetas/reglas";

/**
 * Resolver una tarea propia (o cualquiera del espacio, si se administra). Lo usan «Mi día» y el
 * conector de Claude, así las reglas son las mismas en los dos lados.
 */
export type CtxTareas = { workspaceId: string; userId: number; esAdmin: boolean };
export type ComoQueda = "hecha" | "pendiente" | "no_aplica";
export type ResultadoTarea = { ok: true; titulo: string; cambio: boolean } | { ok: false; error: string };

export const MENSAJES_TAREA = {
  noEncontrada: "No se encontró la tarea.",
  sinAcceso: "No tenés permiso para hacer esto.",
  obligatoria: "Una tarea obligatoria no se puede marcar «No aplica».",
  yaHecha: "Esa tarea ya está hecha.",
  seAprueba: "Esta tarea se cierra sola al aprobar las tarjetas en la ficha del trabajo.",
} as const;
const no = (error: string) => ({ ok: false, error }) as const;

export async function resolverTarea(ctx: CtxTareas, id: string, como: ComoQueda, ahora: Date = new Date()): Promise<ResultadoTarea> {
  const { workspaceId, userId } = ctx;
  const t = await prisma.fotofficeTask.findFirst({
    where: { id, workspaceId },
    select: { id: true, title: true, assigneeUserId: true, required: true, doneAt: true, noAplicaAt: true, origenKey: true },
  });
  if (!t) return no(MENSAJES_TAREA.noEncontrada);
  if (t.assigneeUserId !== userId && !ctx.esAdmin) return no(MENSAJES_TAREA.sinAcceso);

  if (como === "no_aplica") {
    // El motor de etapas no mira `noAplicaAt`: una obligatoria seguiría trabando su etapa.
    if (t.required) return no(MENSAJES_TAREA.obligatoria);
    if (t.doneAt !== null) return no(MENSAJES_TAREA.yaHecha);
    if (t.noAplicaAt !== null) return { ok: true, titulo: t.title, cambio: false };
    const r = await prisma.fotofficeTask.updateMany({ where: { id: t.id, workspaceId, required: false, doneAt: null }, data: { noAplicaAt: ahora, noAplicaByUserId: userId } });
    return { ok: true, titulo: t.title, cambio: r.count > 0 };
  }
  const hecha = como === "hecha";
  // «Pendiente» también deshace un «No aplica».
  if (hecha ? t.doneAt !== null : t.doneAt === null && t.noAplicaAt === null) return { ok: true, titulo: t.title, cambio: false };
  if (esTareaDeAprobacion(t.origenKey)) return no(MENSAJES_TAREA.seAprueba);
  await prisma.fotofficeTask.updateMany({
    where: { id: t.id, workspaceId },
    data: hecha ? { doneAt: ahora, doneByUserId: userId } : { doneAt: null, doneByUserId: null, noAplicaAt: null, noAplicaByUserId: null },
  });
  return { ok: true, titulo: t.title, cambio: true };
}
