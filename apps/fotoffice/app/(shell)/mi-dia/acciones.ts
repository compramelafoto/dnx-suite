"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@repo/db";
import { contextoDeMiDia, miDiaEncendido } from "@/lib/mi-dia/acceso";
import { esTareaDeAprobacion } from "@/lib/tarjetas/reglas";
import { generarEnlaceTelegram } from "@/lib/mi-dia/telegram";

// Archivo "use server": sólo exporta funciones async. Cada acción mira la sesión y el espacio
// activo, que «Mi día» esté encendido y que la tarea sea de quien la toca (o que quien la toca sea
// dueño o administrador). Recién ahí escribe, siempre filtrando por el espacio de la sesión.

type Resultado = { ok: true } | { ok: false; error: string };

const DATOS_INVALIDOS = { ok: false, error: "Los datos no son válidos." } as const;
const SIN_ACCESO = { ok: false, error: "No tenés permiso para hacer esto." } as const;
const APAGADO = { ok: false, error: "«Mi día» no está encendido." } as const;
const NO_ENCONTRADA = { ok: false, error: "No se encontró la tarea." } as const;
const OBLIGATORIA = { ok: false, error: "Una tarea obligatoria no se puede marcar «No aplica»." } as const;
const YA_HECHA = { ok: false, error: "Esa tarea ya está hecha." } as const;
const SE_APRUEBA = { ok: false, error: "Esta tarea se cierra sola al aprobar las tarjetas en la ficha del trabajo." } as const;
const SIN_BOT = { ok: false, error: "Todavía no está conectado el bot de Telegram de FOTOFFICE. Avisale a quien administra." } as const;
const FALLA_TELEGRAM = { ok: false, error: "No se pudo preparar el enlace de Telegram. Probá de nuevo." } as const;

function idValido(v: unknown): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= 100;
}

type Tarea = { id: string; required: boolean; doneAt: Date | null; noAplicaAt: Date | null; origenKey: string | null };
type Preparado = { workspaceId: string; userId: number; tarea: Tarea };

/** Sesión, espacio, interruptor y que la tarea sea de la persona (o que administre el espacio). */
async function preparar(id: string): Promise<Preparado | { ok: false; error: string }> {
  const ctx = await contextoDeMiDia();
  if (!ctx) return SIN_ACCESO;
  if (!(await miDiaEncendido(ctx.workspaceId))) return APAGADO;
  const tarea = await prisma.fotofficeTask.findFirst({
    where: { id, workspaceId: ctx.workspaceId },
    select: { id: true, assigneeUserId: true, required: true, doneAt: true, noAplicaAt: true, origenKey: true },
  });
  if (!tarea) return NO_ENCONTRADA;
  if (tarea.assigneeUserId !== ctx.userId && !ctx.esAdmin) return SIN_ACCESO;
  return { workspaceId: ctx.workspaceId, userId: ctx.userId, tarea };
}

/** Tilda (o destilda) una tarea desde «Mi día». */
export async function tildarDesdeMiDia(id: string, hecha: boolean): Promise<Resultado> {
  if (!idValido(id) || typeof hecha !== "boolean") return DATOS_INVALIDOS;
  const p = await preparar(id);
  if ("ok" in p) return p;
  if (hecha === (p.tarea.doneAt !== null)) return { ok: true };
  if (esTareaDeAprobacion(p.tarea.origenKey)) return SE_APRUEBA;
  await prisma.fotofficeTask.updateMany({
    where: { id: p.tarea.id, workspaceId: p.workspaceId },
    data: hecha ? { doneAt: new Date(), doneByUserId: p.userId } : { doneAt: null, doneByUserId: null },
  });
  revalidatePath("/mi-dia");
  return { ok: true };
}

/**
 * Marca una tarea «No aplica»: deja de contar como pendiente y como atrasada. Sólo las que no son
 * obligatorias, porque el motor de etapas no mira `noAplicaAt` y una obligatoria seguiría trabando
 * su etapa.
 */
export async function noAplicaDesdeMiDia(id: string): Promise<Resultado> {
  if (!idValido(id)) return DATOS_INVALIDOS;
  const p = await preparar(id);
  if ("ok" in p) return p;
  if (p.tarea.required) return OBLIGATORIA;
  if (p.tarea.doneAt !== null) return YA_HECHA;
  if (p.tarea.noAplicaAt !== null) return { ok: true };
  await prisma.fotofficeTask.updateMany({
    where: { id: p.tarea.id, workspaceId: p.workspaceId, required: false, doneAt: null },
    data: { noAplicaAt: new Date(), noAplicaByUserId: p.userId },
  });
  revalidatePath("/mi-dia");
  return { ok: true };
}

/**
 * «Conectar Telegram»: un enlace al bot con un código de un solo uso (30 minutos), atado a quien
 * está en sesión y a su espacio activo. Al tocar «Iniciar» en Telegram queda vinculado su chat.
 */
export async function conectarTelegram(): Promise<{ ok: true; enlace: string } | { ok: false; error: string }> {
  const ctx = await contextoDeMiDia();
  if (!ctx) return SIN_ACCESO;
  if (!(await miDiaEncendido(ctx.workspaceId))) return APAGADO;
  try {
    const enlace = await generarEnlaceTelegram(ctx.workspaceId, ctx.userId);
    return enlace ? { ok: true, enlace } : SIN_BOT;
  } catch {
    console.error("[mi-dia] no se pudo preparar el enlace de Telegram", { codigo: "INTERNO" });
    return FALLA_TELEGRAM;
  }
}
