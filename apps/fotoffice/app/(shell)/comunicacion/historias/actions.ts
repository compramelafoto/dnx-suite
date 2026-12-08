"use server";

import { revalidatePath } from "next/cache";
import { getAuthUser } from "@/lib/auth";
import { COMMUNICATIONS_MODULE_KEY } from "@/lib/communications/constants";
import { contextoDeGalerias } from "@/lib/galerias/contexto";
import { guardarAjustes } from "@/lib/historias/ajustes";
import { ConexionHistoriasConfigError, conectarCuentasDnx } from "@/lib/historias/cuentas";
import { leerAjustesDelFormulario } from "@/lib/historias/panel";
import {
  guardarHistoriasGaleria as guardarCaja,
  guardarProveedores as guardarTablaProveedores,
  publicarYa as publicarAhora,
  rehacerHistoria as rehacer,
  reintentarHistoria as reintentar,
  releerCuestionario as releer,
  sacarHistoria as sacar,
  workspaceUsaHistorias,
  type Respuesta,
} from "@/lib/historias/panel-servidor";
import { getModuleLevel } from "@/lib/permissions/module-access";
import { hasLevel } from "@/lib/permissions/levels";
import { resolveActiveWorkspace } from "@/lib/workspace";

// Archivo "use server": sólo funciones async. Cada acción vuelve a decidir el permiso en el
// servidor (que el botón no se vea es cosmético): Comunicación «Gestionar» para el panel,
// Galería «Gestionar» para la caja de la galería, y en los dos casos el espacio tiene que usar
// las historias (tener su fila de ajustes: hoy, sólo DNX Estudio).

const PANEL = "/comunicacion/historias";
const SIN_PERMISO: Respuesta = { ok: false, error: "No tenés permiso para hacer esto." };
const DATOS_INVALIDOS: Respuesta = { ok: false, error: "Los datos no son válidos." };

function esId(v: unknown): v is string {
  return typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);
}

async function gestorDeComunicacion() {
  const user = await getAuthUser();
  if (!user) return null;
  const workspace = await resolveActiveWorkspace(user.id);
  if (!workspace) return null;
  const level = await getModuleLevel(user.id, workspace.id, COMMUNICATIONS_MODULE_KEY);
  if (!hasLevel(level, "MANAGE")) return null;
  if (!(await workspaceUsaHistorias(workspace.id))) return null;
  return { userId: user.id, workspaceId: workspace.id };
}

async function gestorDeGaleria() {
  const ctx = await contextoDeGalerias("operar");
  if (!ctx || ctx.userId === null) return null;
  if (!(await workspaceUsaHistorias(ctx.workspaceId))) return null;
  return ctx;
}

// --- Panel (Comunicación → Historias) --------------------------------------------------------

/** «Conectar»: lee el token del sistema de Meta y guarda @dnxestudio y @dnxfotografia. */
export async function conectarCuentas(): Promise<Respuesta> {
  const ctx = await gestorDeComunicacion();
  if (!ctx) return SIN_PERMISO;
  try {
    const r = await conectarCuentasDnx(ctx.workspaceId, ctx.userId);
    revalidatePath(PANEL);
    const faltan = (["ESTUDIO", "FOTOGRAFIA"] as const).filter((c) => r[c] === "FALTA");
    if (faltan.length === 0) return { ok: true, mensaje: "Las dos cuentas quedaron conectadas." };
    const nombres = faltan.map((c) => (c === "ESTUDIO" ? "@dnxestudio" : "@dnxfotografia")).join(" y ");
    return { ok: false, error: `El token de Meta no trae ${nombres}: revisá en Business Suite que el usuario del sistema tenga esa página.` };
  } catch (e) {
    if (e instanceof ConexionHistoriasConfigError) return { ok: false, error: e.message };
    console.error("[historias] no se pudieron conectar las cuentas", e instanceof Error ? e.message : "error");
    return { ok: false, error: "Meta no respondió bien al conectar. Probá de nuevo en un rato." };
  }
}

/** Interruptor «Publicar». Apagado, las historias se preparan pero no salen. */
export async function cambiarPublicar(encendido: unknown): Promise<Respuesta> {
  if (typeof encendido !== "boolean") return DATOS_INVALIDOS;
  const ctx = await gestorDeComunicacion();
  if (!ctx) return SIN_PERMISO;
  await guardarAjustes(ctx.workspaceId, { publicar: encendido });
  revalidatePath(PANEL);
  return { ok: true, mensaje: encendido ? "Publicar: encendido. Las historias salen solas en su horario." : "Publicar: apagado. Se preparan pero no salen." };
}

export async function guardarAjustesHistorias(form: unknown): Promise<Respuesta> {
  if (!form || typeof form !== "object") return DATOS_INVALIDOS;
  const f = form as Record<string, unknown>;
  const leidos = leerAjustesDelFormulario({ porDiaPorCuenta: f.porDiaPorCuenta, porEvento: f.porEvento, horarios: f.horarios });
  if (!leidos.ok) return { ok: false, error: leidos.error };
  const ctx = await gestorDeComunicacion();
  if (!ctx) return SIN_PERMISO;
  try {
    await guardarAjustes(ctx.workspaceId, leidos.valor);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo guardar." };
  }
  revalidatePath(PANEL);
  return { ok: true, mensaje: "Ajustes guardados. Se usan desde la próxima preparación (todas las mañanas)." };
}

export async function sacarHistoria(id: unknown): Promise<Respuesta> {
  if (!esId(id)) return DATOS_INVALIDOS;
  const ctx = await gestorDeComunicacion();
  if (!ctx) return SIN_PERMISO;
  const r = await sacar(ctx.workspaceId, id);
  revalidatePath(PANEL);
  return r;
}

export async function rehacerHistoria(id: unknown): Promise<Respuesta> {
  if (!esId(id)) return DATOS_INVALIDOS;
  const ctx = await gestorDeComunicacion();
  if (!ctx) return SIN_PERMISO;
  const r = await rehacer(ctx.workspaceId, id);
  revalidatePath(PANEL);
  return r;
}

/**
 * «Publicar ya». Con el interruptor «Publicar» apagado (semana de prueba) se puede soltar una
 * historia a mano, pero sólo si llega `confirmado: true` (el panel lo pregunta antes).
 */
export async function publicarYa(id: unknown, confirmado?: unknown): Promise<Respuesta> {
  if (!esId(id) || (confirmado !== undefined && typeof confirmado !== "boolean")) return DATOS_INVALIDOS;
  const ctx = await gestorDeComunicacion();
  if (!ctx) return SIN_PERMISO;
  const r = await publicarAhora(ctx.workspaceId, id, { confirmado });
  revalidatePath(PANEL);
  return r;
}

/**
 * «Reintentar» una historia FALLIDA del historial. Puede haber salido igual, así que exige
 * `confirmado: true` (el panel pide revisar Instagram antes).
 */
export async function reintentarHistoria(id: unknown, confirmado?: unknown): Promise<Respuesta> {
  if (!esId(id) || typeof confirmado !== "boolean") return DATOS_INVALIDOS;
  const ctx = await gestorDeComunicacion();
  if (!ctx) return SIN_PERMISO;
  const r = await reintentar(ctx.workspaceId, id, { confirmado });
  revalidatePath(PANEL);
  return r;
}

// --- Caja «Historias» de la galería ------------------------------------------------------------

function refrescarGaleria(galeriaId: string): void {
  revalidatePath(`/galerias/${galeriaId}`);
  revalidatePath(PANEL);
}

export async function guardarHistoriasGaleria(galeriaId: unknown, datos: unknown): Promise<Respuesta> {
  if (!esId(galeriaId) || !datos || typeof datos !== "object") return DATOS_INVALIDOS;
  const ctx = await gestorDeGaleria();
  if (!ctx) return SIN_PERMISO;
  const d = datos as Record<string, unknown>;
  const r = await guardarCaja(ctx.workspaceId, galeriaId, {
    historiasActivas: d.historiasActivas,
    tipoEvento: d.tipoEvento,
    nombreHistoria: d.nombreHistoria,
    protagonistas: d.protagonistas,
    fechaFestejo: d.fechaFestejo,
    fechaNacimiento: d.fechaNacimiento,
    fechaConfirmada: d.fechaConfirmada,
  });
  if (r.ok) refrescarGaleria(galeriaId);
  return r;
}

export async function guardarProveedores(galeriaId: unknown, filas: unknown): Promise<Respuesta> {
  if (!esId(galeriaId)) return DATOS_INVALIDOS;
  const ctx = await gestorDeGaleria();
  if (!ctx) return SIN_PERMISO;
  const r = await guardarTablaProveedores(ctx.workspaceId, galeriaId, filas);
  if (r.ok) refrescarGaleria(galeriaId);
  return r;
}

export async function releerCuestionario(galeriaId: unknown): Promise<Respuesta> {
  if (!esId(galeriaId)) return DATOS_INVALIDOS;
  const ctx = await gestorDeGaleria();
  if (!ctx) return SIN_PERMISO;
  const r = await releer(ctx.workspaceId, galeriaId);
  if (r.ok) refrescarGaleria(galeriaId);
  return r;
}
