"use server";

import { prisma } from "@repo/db";
import { revalidatePath } from "next/cache";
import { responsableVigente } from "@/lib/agentes/canal";
import { enlaceDelConteo, SUJETO_CONTEO } from "@/lib/agentes/stock/conteo";
import { guardarConteo, TEXTOS_CONTEO, type Detalle } from "@/lib/agentes/stock/conteo-servidor";
import { contextoDeMiDia, miDiaEncendido } from "@/lib/mi-dia/acceso";
import { resolverTarea } from "@/lib/mi-dia/tareas";

// Archivo "use server": sólo exporta funciones async. Guarda el conteo la responsable de Stock o
// quien administra el espacio; el resto sólo lo mira.

type Resultado = { ok: true; diferenciasGrandes: number } | { ok: false; error: string };
type Datos = Parameters<typeof guardarConteo>[3];

const DATOS_INVALIDOS = { ok: false, error: "Los datos no son válidos." } as const;
const SIN_ACCESO = { ok: false, error: "No tenés permiso para hacer esto." } as const;
const APAGADO = { ok: false, error: "«Mi día» no está encendido." } as const;
const CAMPOS = ["rollos", "copias", "paquetes", "sueltos"] as const;
const MAX_FILAS = 100;
const FALTAN_RENGLONES = { ok: false, error: "Faltan renglones por contar." } as const;

const idValido = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 100;
const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** Sólo los campos conocidos; null si algo tiene forma rara. */
function leerDatos(v: unknown): Datos | null {
  if (!esObjeto(v) || !Array.isArray(v.llegaron) || !Array.isArray(v.renglones)) return null;
  if (v.llegaron.length > MAX_FILAS || v.renglones.length > MAX_FILAS) return null;
  const datos: Datos = { llegaron: [], renglones: [] };
  for (const l of v.llegaron as unknown[]) {
    if (!esObjeto(l) || !idValido(l.renglonCompraId) || !Number.isInteger(l.cantidad) || (l.cantidad as number) <= 0) return null;
    datos.llegaron.push({ renglonCompraId: l.renglonCompraId, cantidad: l.cantidad as number });
  }
  for (const r of v.renglones as unknown[]) {
    if (!esObjeto(r) || !idValido(r.renglonId) || !esObjeto(r.detalle)) return null;
    const detalle: Detalle = {};
    for (const campo of CAMPOS) {
      const n = r.detalle[campo];
      if (n === undefined) continue;
      if (!Number.isInteger(n) || (n as number) < 0) return null;
      detalle[campo] = n as number;
    }
    datos.renglones.push({ renglonId: r.renglonId, detalle });
  }
  return datos;
}

/**
 * Cierra la tarea «Contar stock». El permiso ya se miró arriba, así que se resuelve aunque la tarea
 * haya quedado a nombre de la responsable anterior. Si falla, el conteo igual quedó guardado.
 */
async function cerrarTarea(workspaceId: string, userId: number, conteoId: string): Promise<void> {
  try {
    const tarea = await prisma.fotofficeTask.findFirst({
      where: { workspaceId, subjectType: SUJETO_CONTEO, subjectId: conteoId },
      select: { id: true },
    });
    if (!tarea) return;
    const r = await resolverTarea({ workspaceId, userId, esAdmin: true }, tarea.id, "hecha");
    if (!r.ok) console.error("[stock] no se pudo tildar la tarea del conteo", { error: r.error });
  } catch {
    console.error("[stock] no se pudo tildar la tarea del conteo");
  }
}

/** Si lo que llega cubre justo los renglones del conteo: guardar lo cierra, no puede quedar a medias. */
async function cubreElConteo(workspaceId: string, conteoId: string, datos: Datos): Promise<boolean> {
  const conteo = await prisma.fotofficeConteoStock.findFirst({ where: { id: conteoId, workspaceId }, select: { id: true } });
  // Si no existe, lo dice `guardarConteo`.
  if (!conteo) return true;
  const renglones = await prisma.fotofficeConteoStockRenglon.findMany({ where: { conteoId }, select: { id: true } });
  const enviados = new Set(datos.renglones.map((r) => r.renglonId));
  return datos.renglones.length === renglones.length && enviados.size === renglones.length && renglones.every((r) => enviados.has(r.id));
}

/** «Listo» en la pantalla del conteo. */
export async function guardarConteoAccion(conteoId: string, datos: unknown): Promise<Resultado> {
  const leidos = leerDatos(datos);
  if (!idValido(conteoId) || !leidos) return DATOS_INVALIDOS;
  const ctx = await contextoDeMiDia();
  if (!ctx) return SIN_ACCESO;
  if (!(await miDiaEncendido(ctx.workspaceId))) return APAGADO;
  try {
    // La responsable de hoy (sigue en el espacio y los agentes están vigentes), como en el resto de Stock.
    if (!ctx.esAdmin && (await responsableVigente(ctx.workspaceId, "STOCK")) !== ctx.userId) return SIN_ACCESO;
    if (!(await cubreElConteo(ctx.workspaceId, conteoId, leidos))) return FALTAN_RENGLONES;
    const r = await guardarConteo(ctx.workspaceId, conteoId, ctx.userId, leidos);
    if (r.ok) await cerrarTarea(ctx.workspaceId, ctx.userId, conteoId);
    // También si no salió: parte de lo que llegó puede haber quedado registrada.
    revalidatePath("/mi-dia");
    revalidatePath(enlaceDelConteo(conteoId));
    return r;
  } catch (e) {
    console.error("[stock] no se pudo guardar el conteo", e);
    return { ok: false, error: TEXTOS_CONTEO.fallo };
  }
}
