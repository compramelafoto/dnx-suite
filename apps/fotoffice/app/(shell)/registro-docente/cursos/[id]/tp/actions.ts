"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { contextoRegistro } from "@/lib/registro-docente/contexto";
import { getterDe } from "@/lib/registro-docente/formulario";
import { obtenerCurso } from "@/lib/registro-docente/servidor";
import { leerFormularioCorreccion, leerFormularioTp } from "@/lib/registro-docente/tp-formulario";
import * as T from "@/lib/registro-docente/tp-servidor";
import { claveDeMaterial, esClaveDeMaterial, type TipoTp } from "@/lib/registro-docente/tp";
import { MAX_BYTES_MATERIAL, MAX_MATERIALES_TP, TIPOS_MATERIAL, criteriosDelTipo, megas } from "@/lib/registro-docente/tp-ia";
import {
  IA_NO_DISPONIBLE,
  borrarMaterialDeTp,
  correccionAutomaticaConClave,
  crearMaterial,
  guardarAjustesIaTp,
  materialesDeTp,
  tpEsDelEspacio,
} from "@/lib/registro-docente/tp-ia-vista";
import { almacenTpConfigurado, borrarMaterial, leerObjeto, urlSubidaMaterial } from "@/lib/registro-docente/tp-almacen";
import { contarPaginasPdf } from "@/lib/registro-docente/tp-ia-archivos";
import { correrCorreccionIa, sugerirCriterios, volverACorregir } from "@/lib/registro-docente/tp-ia-servidor";
import type { SugerenciaIa } from "@/lib/registro-docente/tp-ia-respuesta";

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
  // El tipo que efectivamente quedó en el TP: al editar uno con entregas, no cambia aunque el
  // formulario pida otro.
  let tipo: TipoTp = leido.datos.tipo;
  try {
    if (tpId) tipo = await T.editarTp(ctx.workspaceId, tpId, leido.datos);
    else id = await T.crearTp(ctx.workspaceId, cursoId, leido.datos);
  } catch (e) {
    return { error: mensajeDe(e, "No se pudo guardar el TP.") };
  }
  const ok = tpId ? "TP guardado." : "TP creado. Cuando esté listo, tocá «Publicar» para que los estudiantes lo vean.";
  // La sección de la corrección automática sólo viene cuando la pantalla la mostró habilitada.
  if (g("ia_ajustes") === "1") {
    // Los criterios se leen con el tipo que quedó en el TP; el servidor igual los sanea según ese tipo.
    const error = await guardarAjustesIa(ctx.workspaceId, id, ctx.userId, g, tipo);
    if (error) volver(rutaTp(cursoId, id), { error: `${ok.split(".")[0]}. ${error}` });
  }
  volver(rutaTp(cursoId, id), { ok });
}

/**
 * Ajustes de la corrección automática, después de guardar el TP. Devuelve un aviso para la
 * docente o null. Si las tablas de la etapa 3 todavía no existen (P2021), el TP queda guardado
 * como en la etapa 2 y no se avisa nada (R5).
 */
async function guardarAjustesIa(
  workspaceId: string,
  tpId: string,
  userId: number,
  g: (n: string) => string,
  tipo: TipoTp,
): Promise<string | null> {
  const criterios = Object.fromEntries(criteriosDelTipo(tipo).map((c) => [c.clave, g(`criterio_${c.clave}`) === "1"]));
  try {
    const r = await guardarAjustesIaTp(workspaceId, tpId, userId, {
      corregirConIa: g("corregirConIa") === "1",
      expectativas: g("expectativas"),
      criterios,
    });
    if (r.ok || r.error === IA_NO_DISPONIBLE) return null;
    return "Pero no se pudieron guardar los ajustes de la corrección automática. Probá de nuevo.";
  } catch (e) {
    if ((e as { code?: unknown } | null)?.code === "P2021") return null;
    console.error("[registro-docente] no se pudieron guardar los ajustes de la corrección automática", tpId, e);
    return "Pero no se pudieron guardar los ajustes de la corrección automática. Probá de nuevo.";
  }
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

/** Tope de la función (`maxDuration = 300` de la pantalla de corrección): `after()` corre dentro. */
const DURACION_FUNCION_MS = 300_000;

/**
 * «Volver a corregir»: deja la entrega otra vez en la cola de la corrección automática y la corre
 * después de responder (`after`, con el plazo de la función). Si `after` no alcanza, la toma la
 * tarea programada. Lo que ya guardó la docente no se toca.
 */
export async function volverACorregirAction(fd: FormData) {
  const inicio = Date.now();
  const ctx = await ctxManage();
  const { cursoId, tpId } = botonTp(fd);
  const entregaId = idDe(getterDe(fd)("entregaId"));
  if (!entregaId) volver(rutaTp(cursoId, tpId), { error: "No se encontró la entrega." });
  const ruta = `${rutaTp(cursoId, tpId)}/entregas/${entregaId}`;
  if (!correccionAutomaticaConClave()) volver(ruta, { error: SIN_CLAVE });

  let r: Awaited<ReturnType<typeof volverACorregir>>;
  try {
    r = await volverACorregir(ctx.workspaceId, entregaId);
  } catch (e) {
    console.error("[registro-docente] falló «Volver a corregir»", entregaId, e);
    r = { ok: false, error: "No se pudo pedir la corrección de nuevo. Probá otra vez en un rato." };
  }
  if (!r.ok) volver(ruta, { error: r.error });
  after(() => correrCorreccionIa(entregaId, { plazo: inicio + DURACION_FUNCION_MS }));
  volver(ruta, { ok: "Listo: estamos preparando una propuesta nueva. Tarda un par de minutos." });
}

// ── Material del TP y «Sugerir respuestas desde el material» ────────────────────────────────

type Resultado = { ok: true } | { ok: false; error: string };

const NO_ESTA_EL_TP = "No encontramos ese TP. Volvé a cargar la página.";
const SIN_CLAVE = "La corrección automática no está disponible por ahora.";
const PESA_DEMASIADO = `Ese archivo pesa más de ${megas(MAX_BYTES_MATERIAL)} MB.`;

function tipoDeClave(clave: string): string | null {
  const ext = clave.slice(clave.lastIndexOf(".") + 1);
  return { pdf: "application/pdf", jpg: "image/jpeg", png: "image/png", webp: "image/webp" }[ext] ?? null;
}

/** Borra un objeto que no quedó anotado. Si falla, sólo se anota: la docente ya tiene su aviso. */
async function descartar(clave: string) {
  try {
    await borrarMaterial(clave);
  } catch (e) {
    console.error("[registro-docente] no se pudo borrar el material del almacén", clave, e);
  }
}

/** Primer paso de la subida: enlace firmado para que el navegador suba directo al almacén. */
export async function pedirSubidaMaterialAction(
  tpId: string,
  tipo: string,
  tamano: number,
): Promise<{ ok: true; clave: string; url: string } | { ok: false; error: string }> {
  const ctx = await ctxManage();
  const id = typeof tpId === "string" ? idDe(tpId) : "";
  if (!id) return { ok: false, error: NO_ESTA_EL_TP };
  if (typeof tipo !== "string" || !(TIPOS_MATERIAL as readonly string[]).includes(tipo)) {
    return { ok: false, error: "El material tiene que ser un PDF o una foto (JPG, PNG o WEBP)." };
  }
  if (typeof tamano !== "number" || !Number.isFinite(tamano) || tamano <= 0) {
    return { ok: false, error: "El archivo está vacío. Probá con otro." };
  }
  if (tamano > MAX_BYTES_MATERIAL) {
    return { ok: false, error: `${PESA_DEMASIADO} Subí sólo las partes que hacen falta.` };
  }
  if (!almacenTpConfigurado()) return { ok: false, error: "Por ahora no se puede subir material. Avisanos." };
  if (!(await tpEsDelEspacio(ctx.workspaceId, id))) return { ok: false, error: NO_ESTA_EL_TP };
  if ((await materialesDeTp(ctx.workspaceId, id)).length >= MAX_MATERIALES_TP) {
    return { ok: false, error: `Podés subir hasta ${MAX_MATERIALES_TP} archivos de material por TP.` };
  }
  try {
    const clave = claveDeMaterial(id, randomUUID(), tipo);
    return { ok: true, clave, url: await urlSubidaMaterial(clave, tipo, tamano) };
  } catch (e) {
    console.error("[registro-docente] no se pudo preparar la subida del material", id, e);
    return { ok: false, error: "No se pudo preparar la subida. Probá de nuevo." };
  }
}

/**
 * Después del PUT: el material recién cuenta cuando se anota. Se lee del almacén para saber cuánto
 * pesa y, si es PDF, cuántas páginas tiene. Si no entra (topes de cantidad, páginas o peso total), se
 * borra del almacén (R18). Una clave de otro TP no se lee ni se borra (R15).
 */
export async function confirmarMaterialAction(tpId: string, clave: string, titulo: string): Promise<Resultado> {
  const ctx = await ctxManage();
  const id = typeof tpId === "string" ? idDe(tpId) : "";
  if (!id || typeof clave !== "string" || !esClaveDeMaterial(clave, id)) {
    return { ok: false, error: "Ese archivo no corresponde a este TP. Subilo de nuevo." };
  }
  if (!(await tpEsDelEspacio(ctx.workspaceId, id))) return { ok: false, error: NO_ESTA_EL_TP };
  const tipo = tipoDeClave(clave);
  if (!tipo) return { ok: false, error: "El material tiene que ser un PDF o una foto (JPG, PNG o WEBP)." };

  let bytes: Uint8Array;
  try {
    bytes = await leerObjeto(clave);
  } catch {
    return { ok: false, error: "El archivo no llegó. Probá subirlo de nuevo." };
  }
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES_MATERIAL) {
    await descartar(clave);
    return { ok: false, error: bytes.byteLength === 0 ? "El archivo llegó vacío. Probá de nuevo." : PESA_DEMASIADO };
  }
  let paginas: number | null = null;
  if (tipo === "application/pdf") {
    try {
      paginas = await contarPaginasPdf(bytes);
    } catch {
      await descartar(clave);
      return { ok: false, error: "No pudimos abrir ese PDF. Probá guardarlo de nuevo o subir fotos de las hojas." };
    }
  }
  const r = await crearMaterial(ctx.workspaceId, id, {
    titulo: typeof titulo === "string" ? titulo.trim() : "",
    clave,
    tipo,
    tamano: bytes.byteLength,
    paginas,
  });
  if (!r.ok) {
    await descartar(clave);
    return { ok: false, error: r.error };
  }
  return { ok: true };
}

export async function borrarMaterialAction(tpId: string, materialId: string): Promise<Resultado> {
  const ctx = await ctxManage();
  const id = typeof tpId === "string" ? idDe(tpId) : "";
  const mid = typeof materialId === "string" ? idDe(materialId) : "";
  if (!id || !mid) return { ok: false, error: "No encontramos ese material. Volvé a cargar la página." };
  const r = await borrarMaterialDeTp(ctx.workspaceId, id, mid);
  if (!r.ok) return r;
  await descartar(r.clave);
  return { ok: true };
}

/**
 * «Sugerir respuestas desde el material»: devuelve la propuesta para completar el formulario. No
 * guarda nada del TP: la docente la revisa y toca «Guardar».
 */
export async function sugerirCriteriosAction(
  tpId: string,
): Promise<{ ok: true; sugerencia: SugerenciaIa } | { ok: false; error: string }> {
  const ctx = await ctxManage();
  const id = typeof tpId === "string" ? idDe(tpId) : "";
  if (!id) return { ok: false, error: NO_ESTA_EL_TP };
  if (!correccionAutomaticaConClave()) return { ok: false, error: SIN_CLAVE };
  try {
    return await sugerirCriterios(ctx.workspaceId, id);
  } catch (e) {
    console.error("[registro-docente] falló «Sugerir respuestas desde el material»", id, e);
    return { ok: false, error: "No pudimos leer el material ahora. Probá de nuevo en un rato." };
  }
}
