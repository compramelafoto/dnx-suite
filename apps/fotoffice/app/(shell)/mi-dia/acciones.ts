"use server";

import { revalidatePath } from "next/cache";
import { AGENTES } from "@/lib/agentes/catalogo";
import type { MotivoFaltante } from "@/lib/agentes/stock/faltantes";
import { anotarFaltante, candidatos } from "@/lib/agentes/stock/faltantes-servidor";
import { agregarRenglon, editarRenglon, mandarADaniel, marcarNoSePide, marcarPedido, type ResultadoCompra } from "@/lib/agentes/stock/resolver";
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

const TIPOS_DE_APROBACION = ["NOTA", "MODELO", "RESPUESTA", "SALUDO", "COBRANZA", "SEGUIMIENTO", "COMPRA"];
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
      { workspaceId: ctx.workspaceId, userId: ctx.userId, respaldoUserId, esAdmin: ctx.esAdmin },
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

/** Lo mismo que admite el texto libre de una anotación. */
const MAX_BUSQUEDA = 80;
const MAX_RESULTADOS = 6;
const FALLA_ANOTAR = { ok: false, error: "No se pudo anotar. Probá de nuevo." } as const;
const FALLA_BUSCAR = { ok: false, error: "No se pudo buscar. Probá de nuevo." } as const;

const textoOpcional = (v: unknown) => v === undefined || typeof v === "string";

export type FormularioFaltante = { productId?: string; texto?: string; motivo: MotivoFaltante; comentario?: string };

/**
 * «Falta algo»: anota lo que falta a nombre de quien está en sesión. Cualquiera del equipo puede;
 * el motivo, los largos y que el producto sea del espacio los valida `anotarFaltante`.
 */
export async function anotarFaltanteAccion(form: FormularioFaltante): Promise<{ ok: true; repetido: boolean } | { ok: false; error: string }> {
  if (!form || !textoOpcional(form.productId) || !textoOpcional(form.texto) || !textoOpcional(form.comentario)) return DATOS_INVALIDOS;
  const ctx = await contextoDeMiDia();
  if (!ctx) return SIN_ACCESO;
  if (!(await miDiaEncendido(ctx.workspaceId))) return APAGADO;
  try {
    const { productId, texto, motivo, comentario } = form;
    const r = await anotarFaltante(ctx.workspaceId, { productId, texto, motivo, comentario, userId: ctx.userId, origen: "MI_DIA" });
    return r.ok ? { ok: true, repetido: r.repetido } : r;
  } catch (e) {
    console.error("[mi-dia] no se pudo anotar un faltante", e);
    return FALLA_ANOTAR;
  }
}

/** El buscador de «¿Qué falta?»: productos e insumos del espacio de la sesión. */
export async function buscarParaFaltante(texto: string): Promise<{ ok: true; productos: { id: string; name: string }[] } | { ok: false; error: string }> {
  if (typeof texto !== "string" || texto.length > MAX_BUSQUEDA) return DATOS_INVALIDOS;
  const ctx = await contextoDeMiDia();
  if (!ctx) return SIN_ACCESO;
  if (!(await miDiaEncendido(ctx.workspaceId))) return APAGADO;
  try {
    return { ok: true, productos: await candidatos(ctx.workspaceId, texto, MAX_RESULTADOS) };
  } catch (e) {
    console.error("[mi-dia] no se pudo buscar para un faltante", e);
    return FALLA_BUSCAR;
  }
}

const FALLA_COMPRA = { ok: false, texto: "No se pudo hacer. Probá de nuevo." } as const;

/** Sesión, espacio e interruptor para tocar la propuesta de compra; quién puede lo decide el resolver. */
async function conCompra(hacer: (ctx: { workspaceId: string; quien: { userId: number; esAdmin: boolean } }) => Promise<ResultadoCompra>): Promise<ResultadoCompra> {
  const ctx = await contextoDeMiDia();
  if (!ctx) return { ok: false, texto: SIN_ACCESO.error };
  if (!(await miDiaEncendido(ctx.workspaceId))) return { ok: false, texto: APAGADO.error };
  try {
    const r = await hacer({ workspaceId: ctx.workspaceId, quien: { userId: ctx.userId, esAdmin: ctx.esAdmin } });
    revalidatePath("/mi-dia");
    return r;
  } catch (e) {
    console.error("[mi-dia] no se pudo tocar la propuesta de compra", e);
    return FALLA_COMPRA;
  }
}

const cantidadOpcional = (v: unknown) => v === undefined || (typeof v === "number" && Number.isInteger(v));

/** Propuesta de compra: cambia la cantidad de un renglón (unidades de stock), lo saca o lo vuelve a poner. */
export async function editarRenglonCompra(renglonId: string, cambio: { cantidad?: number; sacar?: boolean }): Promise<ResultadoCompra> {
  if (!idValido(renglonId) || !cambio || !cantidadOpcional(cambio.cantidad) || !(cambio.sacar === undefined || typeof cambio.sacar === "boolean")) {
    return { ok: false, texto: DATOS_INVALIDOS.error };
  }
  const { cantidad, sacar } = cambio;
  return conCompra(({ workspaceId, quien }) =>
    editarRenglon(workspaceId, renglonId, { ...(cantidad === undefined ? {} : { cantidad }), ...(sacar === undefined ? {} : { sacar }) }, quien),
  );
}

/** Propuesta de compra: agrega un producto (o actualiza el que ya estaba). */
export async function agregarRenglonCompra(propuestaId: string, productId: string, cantidad: number): Promise<ResultadoCompra> {
  if (!idValido(propuestaId) || !idValido(productId) || typeof cantidad !== "number" || !Number.isInteger(cantidad)) return { ok: false, texto: DATOS_INVALIDOS.error };
  return conCompra(({ workspaceId, quien }) => agregarRenglon(workspaceId, propuestaId, productId, cantidad, quien));
}

/** Propuesta de compra: «Mandar a Daniel». */
export async function mandarCompraADaniel(propuestaId: string): Promise<ResultadoCompra> {
  if (!idValido(propuestaId)) return { ok: false, texto: DATOS_INVALIDOS.error };
  return conCompra(({ workspaceId, quien }) => mandarADaniel(workspaceId, propuestaId, quien));
}

/** Compra aprobada: «Pedido» (el renglón ya se encargó). */
export async function marcarRenglonPedido(renglonId: string): Promise<ResultadoCompra> {
  if (!idValido(renglonId)) return { ok: false, texto: DATOS_INVALIDOS.error };
  return conCompra(({ workspaceId, quien }) => marcarPedido(workspaceId, renglonId, quien));
}

/** Compra aprobada: «No se pide» (el renglón no se encarga). */
export async function marcarRenglonNoSePide(renglonId: string): Promise<ResultadoCompra> {
  if (!idValido(renglonId)) return { ok: false, texto: DATOS_INVALIDOS.error };
  return conCompra(({ workspaceId, quien }) => marcarNoSePide(workspaceId, renglonId, quien));
}
