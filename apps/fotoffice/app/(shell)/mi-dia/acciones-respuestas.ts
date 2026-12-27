"use server";

import { revalidatePath } from "next/cache";
import { contextoDeMiDia, miDiaEncendido } from "@/lib/mi-dia/acceso";
import { resolverPropuesta, type AccionPropuesta, type ResultadoPropuesta } from "@/lib/vigia/propuestas";
import { quitarBotones } from "@/lib/vigia/telegram";

// Archivo "use server": sólo exporta funciones async. Que la propuesta sea de quien está en sesión
// lo comprueba `resolverPropuesta`.

function accionValida(p: { id: string; accion: string; texto?: string }): AccionPropuesta | null {
  if (!p || typeof p.id !== "string" || p.id.length === 0 || p.id.length > 100) return null;
  if (p.accion === "ENVIAR" || p.accion === "RECHAZAR") return { tipo: p.accion };
  if (p.accion === "CORREGIR" && typeof p.texto === "string" && p.texto.length <= 5000) return { tipo: "CORREGIR", texto: p.texto };
  return null;
}

/** Enviar, corregir o descartar una respuesta a un cliente desde «Mi día». */
export async function resolverRespuesta(p: { id: string; accion: "ENVIAR" | "CORREGIR" | "RECHAZAR"; texto?: string }): Promise<ResultadoPropuesta> {
  const accion = accionValida(p);
  if (!accion) return { ok: false, texto: "Los datos no son válidos." };
  const ctx = await contextoDeMiDia();
  if (!ctx) return { ok: false, texto: "No tenés permiso para hacer esto." };
  if (!(await miDiaEncendido(ctx.workspaceId))) return { ok: false, texto: "«Mi día» no está encendido." };
  try {
    const r = await resolverPropuesta({ workspaceId: ctx.workspaceId, userId: ctx.userId, via: "SESION" }, p.id, accion);
    if (r.ok) await quitarBotones(ctx.workspaceId, p.id);
    revalidatePath("/mi-dia");
    return r;
  } catch (e) {
    console.error("[mi-dia] no se pudo resolver una respuesta", e);
    return { ok: false, texto: "No pudimos confirmar si se hizo. Revisá el chat antes de probar de nuevo." };
  }
}
