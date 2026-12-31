"use server";

import { revalidatePath } from "next/cache";
import { getAuthUser } from "@/lib/auth";
import { contextoRegistro, type CtxRegistro } from "@/lib/registro-docente/contexto";
import { copiarVersion, publicarVersion, retirarVersion } from "@/lib/registro-docente/biblioteca-servidor";
import { mensajeDeErrorPlan } from "@/lib/registro-docente/plan-errores";

/**
 * Acciones de la biblioteca de planificaciones. Todas piden permiso de edición del Registro docente
 * y devuelven `{ ok: false, error }` con un texto para la pantalla (nunca un código interno).
 */

export type Resultado = { ok: true } | { ok: false; error: string };

const BIBLIOTECA = "/registro-docente/biblioteca";
const SIN_PERMISO = { ok: false as const, error: "No tenés permiso para usar la biblioteca." };

async function conPermiso<T extends { ok: boolean }>(fn: (ctx: CtxRegistro) => Promise<T>): Promise<T | { ok: false; error: string }> {
  const ctx = await contextoRegistro("MANAGE");
  if (!ctx) return SIN_PERMISO;
  try {
    return await fn(ctx);
  } catch (err) {
    console.error("[biblioteca-actions]", err);
    return { ok: false, error: mensajeDeErrorPlan(err) };
  }
}

const esTexto = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200;

export type DatosPublicar = {
  autorNombre: string;
  visibilidad: "PUBLICA" | "ENLACE";
  descripcion: string | null;
  archivosConfirmados: string[];
  mantenerAnteriores: boolean;
};

export async function publicarVersionAction(
  pid: string,
  d: DatosPublicar,
): Promise<{ ok: true; numero: number; token: string } | { ok: false; error: string }> {
  return conPermiso(async (ctx) => {
    if (!esTexto(pid)) throw new Error("NO_EXISTE");
    const archivos = Array.isArray(d?.archivosConfirmados) ? d.archivosConfirmados.filter(esTexto) : [];
    const r = await publicarVersion(ctx.workspaceId, ctx.userId, {
      planificacionId: pid,
      autorNombre: typeof d?.autorNombre === "string" ? d.autorNombre.slice(0, 120) : "",
      visibilidad: d?.visibilidad,
      descripcion: typeof d?.descripcion === "string" ? d.descripcion.slice(0, 2000) : null,
      archivosConfirmados: archivos,
      mantenerAnteriores: d?.mantenerAnteriores === true,
    });
    revalidatePath(`/registro-docente/planificaciones/${pid}/publicar`);
    revalidatePath(BIBLIOTECA);
    return { ok: true as const, numero: r.numero, token: r.token };
  });
}

/** Copia una versión (por id si es pública, por token si llegó con el enlace) a una planificación nueva. */
export async function copiarVersionAction(
  a: { id: string } | { token: string },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  return conPermiso(async (ctx) => {
    const cual = a && "token" in a && esTexto(a.token) ? { token: a.token } : a && "id" in a && esTexto(a.id) ? { id: a.id } : null;
    if (!cual) throw new Error("NO_EXISTE");
    const id = await copiarVersion(ctx.workspaceId, cual);
    revalidatePath("/registro-docente/planificaciones");
    return { ok: true as const, id };
  });
}

/** La autora (desde su planificación) o un superadministrador (desde la biblioteca). */
export async function retirarVersionAction(versionId: string, pid: string | null): Promise<Resultado> {
  return conPermiso(async (ctx) => {
    if (!esTexto(versionId)) throw new Error("NO_EXISTE");
    const user = await getAuthUser();
    if (!user) throw new Error("NO_PERMITIDO");
    await retirarVersion(ctx.workspaceId, { id: user.id, globalRole: user.globalRole }, versionId);
    if (pid && esTexto(pid)) revalidatePath(`/registro-docente/planificaciones/${pid}/publicar`);
    revalidatePath(BIBLIOTECA);
    return { ok: true as const };
  });
}
