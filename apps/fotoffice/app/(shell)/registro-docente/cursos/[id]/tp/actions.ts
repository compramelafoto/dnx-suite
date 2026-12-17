"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { contextoRegistro } from "@/lib/registro-docente/contexto";
import { getterDe } from "@/lib/registro-docente/formulario";
import { obtenerCurso } from "@/lib/registro-docente/servidor";
import { leerFormularioCorreccion, leerFormularioTp } from "@/lib/registro-docente/tp-formulario";
import * as T from "@/lib/registro-docente/tp-servidor";

/**
 * Formularios del TP de la docente. Mismo patrón que `registro-docente/actions.ts`: sin permiso
 * vuelve al tablero. Los formularios largos (el TP y la corrección) devuelven `{ error }` para no
 * perder lo escrito; los botones sueltos vuelven a la pantalla con `?ok=` o `?error=`.
 */

const BASE = "/registro-docente";

export type EstadoFormulario = { error: string | null };

async function ctxManage() {
  const ctx = await contextoRegistro("MANAGE");
  if (!ctx) redirect("/dashboard");
  return ctx;
}

/** Ids de la base (cuid/uuid): letras, números, guiones. Cualquier otra cosa no arma rutas. */
const ID = /^[\w-]{1,64}$/;
const idDe = (s: string) => (ID.test(s) ? s : "");

function volver(ruta: string, aviso?: { error?: string; ok?: string }): never {
  revalidatePath(BASE, "layout");
  const p = aviso?.error ? `error=${encodeURIComponent(aviso.error)}` : aviso?.ok ? `ok=${encodeURIComponent(aviso.ok)}` : "";
  redirect(p ? `${ruta}?${p}` : ruta);
}

const rutaTp = (cursoId: string, tpId: string) => `${BASE}/cursos/${cursoId}/tp/${tpId}`;

function mensajeDe(e: unknown, porDefecto: string): string {
  if (!(e instanceof Error)) return porDefecto;
  if (e.message === "NO_EXISTE") return "No se encontró el TP o la entrega. Puede que lo hayan borrado.";
  if (e.message === "TIENE_CORRECCIONES") {
    return "Ya hay correcciones aprobadas: podés cambiar los textos, pero no los % ni agregar o quitar consignas.";
  }
  if (e.message === "NO_APROBADA") return "Sólo se puede habilitar la reentrega de una corrección aprobada.";
  if (e.message === "SIN_REENTREGA") return "No hay una reentrega para cancelar: puede que el estudiante ya haya vuelto a entregar.";
  if (e.message === "CODIGO") return "No se pudo generar el código del TP. Probá de nuevo.";
  // Los de validarPesos ya vienen escritos para la docente.
  return /^[A-Z_]+$/.test(e.message) ? porDefecto : e.message;
}

// ── Crear y editar ───────────────────────────────────────────────────────────────────────────

/** Crea (sin `tpId`) o edita el TP. Al terminar va a la bandeja del TP. */
export async function guardarTpAction(_prev: EstadoFormulario, fd: FormData): Promise<EstadoFormulario> {
  const ctx = await ctxManage();
  const g = getterDe(fd);
  const cursoId = idDe(g("cursoId"));
  const tpId = idDe(g("tpId"));
  if (!cursoId) return { error: "No se encontró el curso." };

  const leido = leerFormularioTp(g);
  if (!leido.ok) return { error: leido.error };

  const curso = await obtenerCurso(ctx.workspaceId, cursoId);
  if (!curso) return { error: "No se encontró el curso." };
  if (!curso.reglas.valores.periodos.some((p) => p.clave === leido.datos.periodo)) {
    return { error: "Ese período no es de este curso." };
  }

  let id = tpId;
  try {
    if (tpId) await T.editarTp(ctx.workspaceId, tpId, leido.datos);
    else id = await T.crearTp(ctx.workspaceId, cursoId, leido.datos);
  } catch (e) {
    return { error: mensajeDe(e, "No se pudo guardar el TP.") };
  }
  volver(rutaTp(cursoId, id), { ok: tpId ? "TP guardado." : "TP creado. Cuando esté listo, tocá «Publicar» para que los estudiantes lo vean." });
}

// ── Publicar, cerrar, reabrir ────────────────────────────────────────────────────────────────

function botonTp(fd: FormData) {
  const g = getterDe(fd);
  return { cursoId: idDe(g("cursoId")), tpId: idDe(g("tpId")) };
}

export async function publicarTpAction(fd: FormData) {
  const ctx = await ctxManage();
  const { cursoId, tpId } = botonTp(fd);
  const ruta = rutaTp(cursoId, tpId);
  try {
    await T.publicarTp(ctx.workspaceId, tpId);
  } catch (e) {
    volver(ruta, { error: mensajeDe(e, "No se pudo publicar el TP.") });
  }
  volver(ruta, { ok: "TP publicado: compartí el enlace o el QR con el curso." });
}

export async function cerrarTpAction(fd: FormData) {
  const ctx = await ctxManage();
  const { cursoId, tpId } = botonTp(fd);
  const ruta = rutaTp(cursoId, tpId);
  try {
    await T.cerrarTp(ctx.workspaceId, tpId);
  } catch (e) {
    volver(ruta, { error: mensajeDe(e, "No se pudieron cerrar las entregas.") });
  }
  volver(ruta, { ok: "Entregas cerradas: nadie más puede entregar ni cambiar su entrega." });
}

export async function reabrirTpAction(fd: FormData) {
  const ctx = await ctxManage();
  const { cursoId, tpId } = botonTp(fd);
  const ruta = rutaTp(cursoId, tpId);
  try {
    await T.reabrirTp(ctx.workspaceId, tpId);
  } catch (e) {
    volver(ruta, { error: mensajeDe(e, "No se pudieron reabrir las entregas.") });
  }
  volver(ruta, { ok: "Entregas abiertas de nuevo." });
}

// ── Corrección ───────────────────────────────────────────────────────────────────────────────

/**
 * Guarda la corrección. El botón dice qué hacer: `accion=guardar`, `aprobar` o `siguiente`
 * (aprobar y pasar a la próxima por corregir).
 */
export async function corregirAction(_prev: EstadoFormulario, fd: FormData): Promise<EstadoFormulario> {
  const ctx = await ctxManage();
  const g = getterDe(fd);
  const cursoId = idDe(g("cursoId"));
  const tpId = idDe(g("tpId"));
  const entregaId = idDe(g("entregaId"));
  const siguienteId = idDe(g("siguienteId"));
  const accion = g("accion");
  // Marca de la entrega que la docente tenía en pantalla (ISO); el servidor la compara.
  const version = g("version").trim();
  if (!entregaId) return { error: "No se encontró la entrega." };
  const aprobar = accion === "aprobar" || accion === "siguiente";

  let r: Awaited<ReturnType<typeof T.guardarCorreccion>>;
  try {
    r = await T.guardarCorreccion(ctx.workspaceId, entregaId, leerFormularioCorreccion(fd.entries()), ctx.userId, aprobar, version || undefined);
  } catch (e) {
    return { error: mensajeDe(e, "No se pudo guardar la corrección.") };
  }
  if (!r.ok) return { error: r.error };

  const base = `${rutaTp(cursoId, tpId)}/entregas`;
  if (accion === "siguiente" && siguienteId) volver(`${base}/${siguienteId}`, { ok: "Aprobada. Esta es la siguiente por corregir." });
  if (accion === "siguiente") volver(rutaTp(cursoId, tpId), { ok: "Aprobada. No quedan entregas por corregir." });
  volver(`${base}/${entregaId}`, { ok: aprobar ? "Corrección aprobada: la nota ya está en la planilla." : "Corrección guardada (todavía sin aprobar)." });
}

export async function habilitarReentregaAction(fd: FormData) {
  const ctx = await ctxManage();
  const { cursoId, tpId } = botonTp(fd);
  const entregaId = idDe(getterDe(fd)("entregaId"));
  const ruta = `${rutaTp(cursoId, tpId)}/entregas/${entregaId}`;
  try {
    await T.habilitarReentrega(ctx.workspaceId, entregaId);
  } catch (e) {
    volver(ruta, { error: mensajeDe(e, "No se pudo habilitar la reentrega.") });
  }
  volver(ruta, { ok: "Reentrega habilitada: el estudiante puede cambiar sus fotos y volver a entregar. La nota de la planilla queda hasta que vuelvas a aprobar." });
}

export async function cancelarReentregaAction(fd: FormData) {
  const ctx = await ctxManage();
  const { cursoId, tpId } = botonTp(fd);
  const entregaId = idDe(getterDe(fd)("entregaId"));
  const ruta = `${rutaTp(cursoId, tpId)}/entregas/${entregaId}`;
  try {
    await T.cancelarReentrega(ctx.workspaceId, entregaId);
  } catch (e) {
    volver(ruta, { error: mensajeDe(e, "No se pudo cancelar la reentrega.") });
  }
  volver(ruta, { ok: "Reentrega cancelada: la entrega vuelve a estar aprobada con la misma nota." });
}
