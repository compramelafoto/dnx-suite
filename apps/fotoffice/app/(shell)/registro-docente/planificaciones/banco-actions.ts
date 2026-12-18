"use server";

import { revalidatePath } from "next/cache";
import { contextoRegistro, type CtxRegistro } from "@/lib/registro-docente/contexto";
import * as B from "@/lib/registro-docente/banco-servidor";
import { TIPOS_DOCUMENTO, type TipoDocumento } from "@/lib/registro-docente/banco";
import { sanearEntradaConsigna, sanearItemsDocumento } from "@/lib/registro-docente/banco-pantalla";
import { mensajeDeErrorPlan } from "@/lib/registro-docente/plan-errores";
import { listarPlanificaciones, obtenerPlanificacion } from "@/lib/registro-docente/plan-servidor";

/**
 * Acciones del banco de consignas y de los documentos. Todas piden permiso de edición del Registro
 * docente y trabajan sobre el espacio activo. Lo que llega del navegador se arma campo por campo
 * antes de pasarlo al servidor: nunca se esparce el objeto que manda el cliente.
 */

export type Resultado = { ok: true } | { ok: false; error: string };
export type ResultadoConId = { ok: true; id: string } | { ok: false; error: string };

const LISTA = "/registro-docente/planificaciones";
const SIN_PERMISO = { ok: false as const, error: "No tenés permiso para cambiar la planificación." };

const rutaPlan = (pid: string) => `${LISTA}/${pid}`;
const rutaRecursos = (pid: string) => `${LISTA}/${pid}/recursos`;
const rutaConsigna = (pid: string, cid: string) => `${LISTA}/${pid}/consignas/${cid}`;
const rutaDocumento = (pid: string, did: string) => `${LISTA}/${pid}/documentos/${did}`;

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const strONull = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** Mensajes que `crearDocumento` tira ya escritos para la docente. */
const ERRORES_CREAR = ["Elegí el tipo de documento.", "Falta el título."];

async function conPermiso<T extends { ok: boolean }>(fn: (ctx: CtxRegistro) => Promise<T>): Promise<T | { ok: false; error: string }> {
  const ctx = await contextoRegistro("MANAGE");
  if (!ctx) return SIN_PERMISO;
  try {
    return await fn(ctx);
  } catch (err) {
    console.error("[banco-actions]", err);
    if (err instanceof Error && ERRORES_CREAR.includes(err.message)) return { ok: false, error: err.message };
    return { ok: false, error: mensajeDeErrorPlan(err) };
  }
}

function refrescar(...rutas: string[]) {
  for (const r of rutas) revalidatePath(r);
}

// ── Consignas ─────────────────────────────────────────────────────────────────────────────────

export async function guardarConsignaAction(
  pid: string,
  d: { id?: string | null; unidadId: string; claseId: string | null; entrada: unknown; materiales: unknown },
): Promise<ResultadoConId> {
  return conPermiso(async (ctx) => {
    const materiales = Array.isArray(d.materiales)
      ? d.materiales
          .filter((m): m is Record<string, unknown> => !!m && typeof m === "object" && typeof (m as Record<string, unknown>).materialId === "string")
          .slice(0, 200)
          .map((m) => ({ materialId: str(m.materialId), ubicacion: strONull(m.ubicacion) }))
      : [];
    const id = strONull(d.id) ?? undefined;
    const r = await B.guardarConsigna(ctx.workspaceId, {
      id,
      planificacionId: str(pid),
      unidadId: str(d.unidadId),
      claseId: strONull(d.claseId),
      entrada: sanearEntradaConsigna(d.entrada),
      materiales,
    });
    if (!r.ok) return r;
    refrescar(rutaRecursos(pid), rutaConsigna(pid, r.id));
    return { ok: true as const, id: r.id };
  });
}

export async function archivarConsignaAction(pid: string, cid: string, archivada: boolean): Promise<Resultado> {
  return conPermiso(async (ctx) => {
    await B.archivarConsigna(ctx.workspaceId, str(cid), archivada === true);
    refrescar(rutaRecursos(pid), rutaConsigna(pid, cid));
    return { ok: true as const };
  });
}

export async function borrarConsignaAction(pid: string, cid: string): Promise<Resultado> {
  return conPermiso(async (ctx) => {
    const r = await B.borrarConsigna(ctx.workspaceId, str(cid));
    if (!r.ok) return r;
    refrescar(rutaRecursos(pid));
    return { ok: true as const };
  });
}

export type ConsignaDeOtraPlan = { id: string; unidad: string; tipo: string; enunciado: string; puntaje: number };

/** Otras planificaciones del espacio con sus consignas activas, para «Traer de otra planificación». */
export async function consignasDeOtraPlanificacionAction(
  pid: string,
  origenId: string,
): Promise<{ ok: true; consignas: ConsignaDeOtraPlan[] } | { ok: false; error: string }> {
  return conPermiso(async (ctx) => {
    if (str(origenId) === str(pid)) return { ok: true as const, consignas: [] };
    const planes = await listarPlanificaciones(ctx.workspaceId);
    if (!planes.some((p) => p.id === origenId)) throw new Error("NO_EXISTE");
    const [consignas, origen] = await Promise.all([
      B.listarConsignas(ctx.workspaceId, str(origenId)),
      obtenerPlanificacion(ctx.workspaceId, str(origenId)),
    ]);
    const nombre = new Map<string, string>((origen?.unidades ?? []).map((u, i): [string, string] => [u.id, `Unidad ${i + 1}: ${u.titulo}`]));
    return {
      ok: true as const,
      consignas: consignas.map((c) => ({ id: c.id, unidad: nombre.get(c.unidadId) ?? "", tipo: c.tipo, enunciado: c.enunciado, puntaje: c.puntaje })),
    };
  });
}

export async function traerConsignasAction(pid: string, unidadId: string, ids: unknown): Promise<{ ok: true; cantidad: number } | { ok: false; error: string }> {
  return conPermiso(async (ctx) => {
    const lista = Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string" && x !== "").slice(0, 200) : [];
    const cantidad = await B.traerConsignas(ctx.workspaceId, { ids: lista, planificacionId: str(pid), unidadId: str(unidadId) });
    refrescar(rutaRecursos(pid));
    return { ok: true as const, cantidad };
  });
}

// ── Documentos ────────────────────────────────────────────────────────────────────────────────

export async function crearDocumentoAction(pid: string, unidadId: string | null, tipo: string, titulo: string): Promise<ResultadoConId> {
  return conPermiso(async (ctx) => {
    if (!(TIPOS_DOCUMENTO as readonly string[]).includes(tipo)) return { ok: false as const, error: "Elegí el tipo de documento." };
    const id = await B.crearDocumento(ctx.workspaceId, {
      planificacionId: str(pid),
      unidadId: strONull(unidadId),
      tipo: tipo as TipoDocumento,
      titulo: str(titulo),
    });
    refrescar(rutaRecursos(pid));
    return { ok: true as const, id };
  });
}

export async function guardarDocumentoAction(
  pid: string,
  did: string,
  d: { titulo: unknown; instrucciones: unknown; versiones: unknown; items: unknown },
): Promise<Resultado> {
  return conPermiso(async (ctx) => {
    const versiones = typeof d.versiones === "number" ? d.versiones : Number(str(d.versiones));
    const r = await B.guardarDocumento(ctx.workspaceId, str(did), {
      titulo: str(d.titulo),
      instrucciones: strONull(d.instrucciones),
      versiones,
      items: sanearItemsDocumento(d.items),
    });
    if (!r.ok) return r;
    refrescar(rutaRecursos(pid), rutaDocumento(pid, did));
    return { ok: true as const };
  });
}

export async function regenerarMezclaAction(pid: string, did: string): Promise<Resultado> {
  return conPermiso(async (ctx) => {
    await B.regenerarMezcla(ctx.workspaceId, str(did));
    refrescar(rutaDocumento(pid, did));
    return { ok: true as const };
  });
}

export async function borrarDocumentoAction(pid: string, did: string): Promise<Resultado> {
  return conPermiso(async (ctx) => {
    await B.borrarDocumento(ctx.workspaceId, str(did));
    refrescar(rutaRecursos(pid), rutaPlan(pid));
    return { ok: true as const };
  });
}
