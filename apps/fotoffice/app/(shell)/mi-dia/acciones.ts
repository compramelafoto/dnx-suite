"use server";

import { revalidatePath } from "next/cache";
import { AGENTES } from "@/lib/agentes/catalogo";
import { contextoDeMiDia, miDiaEncendido } from "@/lib/mi-dia/acceso";
import { leerAjustesMiDia } from "@/lib/mi-dia/ajustes";
import { resolverAprobacion, type PedidoAprobacion, type ResultadoAprobacion } from "@/lib/mi-dia/resolver-aprobacion";
import { resolverTarea, type ComoQueda } from "@/lib/mi-dia/tareas";
import { generarEnlaceTelegram } from "@/lib/mi-dia/telegram";

// Archivo "use server": sólo exporta funciones async. Cada acción mira la sesión y el espacio
// activo, que «Mi día» esté encendido y que la tarea sea de quien la toca (o que quien la toca sea
// dueño o administrador). Recién ahí escribe, siempre filtrando por el espacio de la sesión.

type Resultado = { ok: true } | { ok: false; error: string };

const DATOS_INVALIDOS = { ok: false, error: "Los datos no son válidos." } as const;
const SIN_ACCESO = { ok: false, error: "No tenés permiso para hacer esto." } as const;
const APAGADO = { ok: false, error: "«Mi día» no está encendido." } as const;
const SIN_BOT = { ok: false, error: "Todavía no está conectado el bot de Telegram de FOTOFFICE. Avisale a quien administra." } as const;
const FALLA_TELEGRAM = { ok: false, error: "No se pudo preparar el enlace de Telegram. Probá de nuevo." } as const;

function idValido(v: unknown): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= 100;
}

/** Sesión, espacio e interruptor; de quién es la tarea lo mira `resolverTarea`. */
async function resolver(id: string, como: ComoQueda): Promise<Resultado> {
  const ctx = await contextoDeMiDia();
  if (!ctx) return SIN_ACCESO;
  if (!(await miDiaEncendido(ctx.workspaceId))) return APAGADO;
  const r = await resolverTarea(ctx, id, como);
  if (!r.ok) return r;
  if (r.cambio) revalidatePath("/mi-dia");
  return { ok: true };
}

/** Tilda (o destilda) una tarea desde «Mi día». */
export async function tildarDesdeMiDia(id: string, hecha: boolean): Promise<Resultado> {
  if (!idValido(id) || typeof hecha !== "boolean") return DATOS_INVALIDOS;
  return resolver(id, hecha ? "hecha" : "pendiente");
}

/**
 * Marca una tarea «No aplica»: deja de contar como pendiente y como atrasada. Sólo las que no son
 * obligatorias, porque el motor de etapas no mira `noAplicaAt` y una obligatoria seguiría trabando
 * su etapa.
 */
export async function noAplicaDesdeMiDia(id: string): Promise<Resultado> {
  if (!idValido(id)) return DATOS_INVALIDOS;
  return resolver(id, "no_aplica");
}

const TIPOS_DE_APROBACION = ["NOTA", "MODELO", "RESPUESTA", "SALUDO", "COBRANZA", "SEGUIMIENTO"];
const ACCIONES_DE_APROBACION = ["APROBAR", "CORREGIR", "DESCARTAR"];
/** Sólo para Seguimiento de consultas (paso 3). */
const ACCIONES_DE_SEGUIMIENTO = ["POSPONER", "PERDIDA"];
const MAX_PEDIDO = 2000;

function pedidoValido(p: PedidoAprobacion): boolean {
  return (
    !!p &&
    AGENTES.includes(p.agente) &&
    TIPOS_DE_APROBACION.includes(p.tipo) &&
    (ACCIONES_DE_APROBACION.includes(p.accion) || (p.tipo === "SEGUIMIENTO" && ACCIONES_DE_SEGUIMIENTO.includes(p.accion))) &&
    (p.motivoId === undefined || idValido(p.motivoId)) &&
    idValido(p.id) &&
    (p.pedido === undefined || (typeof p.pedido === "string" && p.pedido.length <= MAX_PEDIDO))
  );
}

/**
 * «Para aprobar»: aprobar, corregir o descartar lo que preparó un agente. Que le toque a quien
 * está en sesión lo comprueba `resolverAprobacion`.
 */
export async function resolverDesdeMiDia(p: PedidoAprobacion): Promise<ResultadoAprobacion> {
  if (!pedidoValido(p)) return { ok: false, texto: DATOS_INVALIDOS.error };
  const ctx = await contextoDeMiDia();
  if (!ctx) return { ok: false, texto: SIN_ACCESO.error };
  if (!(await miDiaEncendido(ctx.workspaceId))) return { ok: false, texto: APAGADO.error };
  try {
    const { respaldoUserId } = await leerAjustesMiDia(ctx.workspaceId);
    const { agente, tipo, id, accion, pedido, motivoId } = p;
    const r = await resolverAprobacion(
      { workspaceId: ctx.workspaceId, userId: ctx.userId, respaldoUserId },
      { agente, tipo, id, accion, pedido, ...(motivoId === undefined ? {} : { motivoId }) },
      new Date(),
    );
    // También si no salió: lo que se mostraba puede haber quedado viejo.
    revalidatePath("/mi-dia");
    return r;
  } catch (e) {
    console.error("[mi-dia] no se pudo resolver una aprobación", e);
    return { ok: false, texto: "No se pudo hacer. Probá de nuevo." };
  }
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
