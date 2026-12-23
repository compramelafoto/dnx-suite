import "server-only";
import { prisma } from "@repo/db";
import { puedeEnContexto } from "@/lib/access/policy";
import { etiquetaDeUsuario } from "@/lib/listado/acceso";
import type { CtxConsultas } from "@/lib/consultas/catalogo";
import { leerConexionTelegram, MENSAJES_TELEGRAM, MINUTOS_CODIGO, type ConexionTelegram, type ResultadoTelegram } from "@/lib/telegram/conexion";
import { codigoDeVinculo } from "@/lib/telegram/webhook";
import type { HorarioPunto } from "./horario";

/**
 * Los puntos de recepción (por ejemplo Lavalle 525): dónde se reciben y entregan trabajos, con su
 * horario, su responsable y el grupo de Telegram donde se coordinan las entregas y retiros.
 * Nunca loguea chats ni códigos.
 */

export const MEDIOS_PUNTO = ["VHS", "DVD", "CD"] as const;

export const MENSAJES_PUNTO = {
  sinPermiso: "Sólo el dueño o un administrador pueden configurar los puntos de recepción.",
  nombre: "Poné el nombre del punto.",
  direccion: "Poné la dirección del punto.",
  horario: "El horario no es válido: la hora de apertura tiene que ser menor que la de cierre (entre 0 y 24).",
  horarioSabado: "El horario del sábado no es válido: completá las dos horas (la de apertura menor que la de cierre, entre 0 y 24) o dejalas vacías.",
  dias: "Elegí al menos un día de atención.",
  medios: "Elegí al menos un medio: VHS, DVD o CD.",
  responsable: "Esa persona no forma parte del equipo.",
  circuito: "Ese circuito no existe o no está activo.",
  noExiste: "No encontramos ese punto.",
  fallo: "No se pudo guardar el punto. ¿Ya se aplicó el SQL de los puntos de recepción?",
} as const;

export type PuntoRecepcion = HorarioPunto & {
  id: string;
  workspaceId: string;
  nombre: string;
  direccion: string;
  localidad: string;
  medios: string[];
  responsableUserId: number | null;
  circuitId: string | null;
  telegramChatId: string | null;
  telegramChatNombre: string | null;
  activo: boolean;
};

const SELECCION = {
  id: true, workspaceId: true, nombre: true, direccion: true, localidad: true, horaDesde: true, horaHasta: true, horaDesdeSabado: true, horaHastaSabado: true,
  dias: true, medios: true, responsableUserId: true, circuitId: true, telegramChatId: true, telegramChatNombre: true, activo: true,
} as const;

/** Lo mínimo de la base que usa este módulo: se reemplaza en las pruebas. */
export type DbPuntos = {
  puntos: {
    listarActivos: (workspaceId: string) => Promise<PuntoRecepcion[]>;
    listarTodos: (workspaceId: string) => Promise<PuntoRecepcion[]>;
    porId: (workspaceId: string, id: string) => Promise<PuntoRecepcion | null>;
    porChat: (workspaceId: string, chatId: string) => Promise<PuntoRecepcion | null>;
    crear: (workspaceId: string, datos: DatosPunto) => Promise<void>;
    actualizar: (workspaceId: string, id: string, datos: DatosPunto) => Promise<boolean>;
    ponerCodigo: (workspaceId: string, id: string, codigo: string, vence: Date) => Promise<boolean>;
  };
  esDelEquipo: (workspaceId: string, userId: number) => Promise<boolean>;
  circuitoActivo: (workspaceId: string, circuitId: string) => Promise<boolean>;
};

export type DatosPunto = HorarioPunto & {
  nombre: string;
  direccion: string;
  localidad: string;
  medios: string[];
  responsableUserId: number | null;
  circuitId: string | null;
  activo: boolean;
};

const dbReal: DbPuntos = {
  puntos: {
    listarActivos: (workspaceId) =>
      prisma.fotofficePuntoRecepcion.findMany({ where: { workspaceId, activo: true }, select: SELECCION, orderBy: { nombre: "asc" } }),
    listarTodos: (workspaceId) =>
      prisma.fotofficePuntoRecepcion.findMany({ where: { workspaceId }, select: SELECCION, orderBy: [{ activo: "desc" }, { nombre: "asc" }] }),
    porId: (workspaceId, id) => prisma.fotofficePuntoRecepcion.findFirst({ where: { id, workspaceId }, select: SELECCION }),
    porChat: (workspaceId, chatId) =>
      prisma.fotofficePuntoRecepcion.findFirst({ where: { workspaceId, telegramChatId: chatId, activo: true }, select: SELECCION }),
    crear: async (workspaceId, datos) => {
      await prisma.fotofficePuntoRecepcion.create({ data: { workspaceId, ...datos } });
    },
    actualizar: async (workspaceId, id, datos) => (await prisma.fotofficePuntoRecepcion.updateMany({ where: { id, workspaceId }, data: datos })).count === 1,
    ponerCodigo: async (workspaceId, id, codigo, vence) =>
      (await prisma.fotofficePuntoRecepcion.updateMany({ where: { id, workspaceId }, data: { linkCode: codigo, linkCodeExpiresAt: vence } })).count === 1,
  },
  esDelEquipo: async (workspaceId, userId) => (await prisma.workspaceMembership.findFirst({ where: { workspaceId, userId }, select: { id: true } })) !== null,
  circuitoActivo: async (workspaceId, circuitId) =>
    (await prisma.fotofficeCircuit.findFirst({ where: { id: circuitId, workspaceId, isActive: true }, select: { id: true } })) !== null,
};

export type DepsPuntos = { db?: DbPuntos; ahora?: () => Date; conexion?: (workspaceId: string) => Promise<ConexionTelegram | null> };

function registrar(donde: string, e: unknown): void {
  const codigo = (e as { code?: unknown } | null)?.code;
  if (codigo === "P2021") console.warn(`[puntos] ${donde}: falta aplicar el SQL de los puntos de recepción`);
  else console.error(`[puntos] ${donde} falló`, { codigo: typeof codigo === "string" ? codigo : null });
}

const no = (error: string): { ok: false; error: string } => ({ ok: false, error });
const puedeConfigurar = (ctx: CtxConsultas) => ctx.userId !== null && puedeEnContexto(ctx, "configurar");

export async function puntosActivos(workspaceId: string, deps: DepsPuntos = {}): Promise<PuntoRecepcion[]> {
  try {
    return await (deps.db ?? dbReal).puntos.listarActivos(workspaceId);
  } catch (e) {
    registrar("puntosActivos", e);
    return [];
  }
}

/** Todos los puntos del workspace, activos o no (para la pantalla de configuración). */
export async function puntosDelWorkspace(workspaceId: string, deps: DepsPuntos = {}): Promise<PuntoRecepcion[]> {
  try {
    return await (deps.db ?? dbReal).puntos.listarTodos(workspaceId);
  } catch (e) {
    registrar("puntosDelWorkspace", e);
    return [];
  }
}

export async function puntoPorId(workspaceId: string, id: string, deps: DepsPuntos = {}): Promise<PuntoRecepcion | null> {
  try {
    return await (deps.db ?? dbReal).puntos.porId(workspaceId, id);
  } catch (e) {
    registrar("puntoPorId", e);
    return null;
  }
}

/** El punto cuyo grupo de Telegram es ese chat (para saber de qué punto viene una respuesta). */
export async function puntoPorChatTelegram(workspaceId: string, chatId: string, deps: DepsPuntos = {}): Promise<PuntoRecepcion | null> {
  try {
    return await (deps.db ?? dbReal).puntos.porChat(workspaceId, chatId);
  } catch (e) {
    registrar("puntoPorChatTelegram", e);
    return null;
  }
}

const texto = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const entero = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) ? v : null);

/** Crea (sin `id`) o actualiza (con `id` del workspace) un punto. Pide `configurar`. */
export async function guardarPunto(ctx: CtxConsultas, datos: unknown, deps: DepsPuntos = {}): Promise<ResultadoTelegram> {
  if (!puedeConfigurar(ctx)) return no(MENSAJES_PUNTO.sinPermiso);
  const d = datos && typeof datos === "object" && !Array.isArray(datos) ? (datos as Record<string, unknown>) : {};

  const nombre = texto(d.nombre);
  if (!nombre) return no(MENSAJES_PUNTO.nombre);
  const direccion = texto(d.direccion);
  if (!direccion) return no(MENSAJES_PUNTO.direccion);

  const horaDesde = entero(d.horaDesde);
  const horaHasta = entero(d.horaHasta);
  if (horaDesde === null || horaHasta === null || horaDesde < 0 || horaHasta > 24 || horaDesde >= horaHasta) return no(MENSAJES_PUNTO.horario);
  // El sábado puede tener su propio horario (opcional): las dos horas o ninguna.
  const sinSabado = (v: unknown) => v === undefined || v === null;
  const horaDesdeSabado = sinSabado(d.horaDesdeSabado) ? null : entero(d.horaDesdeSabado);
  const horaHastaSabado = sinSabado(d.horaHastaSabado) ? null : entero(d.horaHastaSabado);
  if (sinSabado(d.horaDesdeSabado) !== sinSabado(d.horaHastaSabado)) return no(MENSAJES_PUNTO.horarioSabado);
  if (!sinSabado(d.horaDesdeSabado)) {
    if (horaDesdeSabado === null || horaHastaSabado === null || horaDesdeSabado < 0 || horaHastaSabado > 24 || horaDesdeSabado >= horaHastaSabado) {
      return no(MENSAJES_PUNTO.horarioSabado);
    }
  }

  const diasCrudos = Array.isArray(d.dias) ? d.dias : [];
  if (diasCrudos.length === 0 || !diasCrudos.every((x) => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 6)) return no(MENSAJES_PUNTO.dias);
  const dias = [...new Set(diasCrudos as number[])].sort((a, b) => a - b);

  const mediosCrudos = Array.isArray(d.medios) ? d.medios : [];
  const permitidos: readonly unknown[] = MEDIOS_PUNTO;
  if (mediosCrudos.length === 0 || !mediosCrudos.every((x) => permitidos.includes(x))) return no(MENSAJES_PUNTO.medios);
  const medios = MEDIOS_PUNTO.filter((m) => mediosCrudos.includes(m));

  const responsableUserId = d.responsableUserId === undefined || d.responsableUserId === null ? null : entero(d.responsableUserId);
  if (d.responsableUserId !== undefined && d.responsableUserId !== null && responsableUserId === null) return no(MENSAJES_PUNTO.responsable);
  const circuitId = d.circuitId === undefined || d.circuitId === null || d.circuitId === "" ? null : texto(d.circuitId);
  if (d.circuitId !== undefined && d.circuitId !== null && d.circuitId !== "" && !circuitId) return no(MENSAJES_PUNTO.circuito);
  const id = texto(d.id);
  const { workspaceId } = ctx;
  const db = deps.db ?? dbReal;

  try {
    if (responsableUserId !== null && !(await db.esDelEquipo(workspaceId, responsableUserId))) return no(MENSAJES_PUNTO.responsable);
    if (circuitId !== null && !(await db.circuitoActivo(workspaceId, circuitId))) return no(MENSAJES_PUNTO.circuito);
    const fila: DatosPunto = {
      nombre, direccion, localidad: texto(d.localidad), horaDesde, horaHasta, horaDesdeSabado, horaHastaSabado, dias, medios,
      responsableUserId, circuitId, activo: d.activo === false ? false : true,
    };
    if (!id) {
      await db.puntos.crear(workspaceId, fila);
      return { ok: true };
    }
    return (await db.puntos.actualizar(workspaceId, id, fila)) ? { ok: true } : no(MENSAJES_PUNTO.noExiste);
  } catch (e) {
    registrar("guardarPunto", e);
    return no(MENSAJES_PUNTO.fallo);
  }
}

/**
 * Un código nuevo para vincular el grupo del punto y el enlace que agrega el bot a un grupo
 * (`?startgroup=`), que manda `/start <código>` dentro del grupo. Vence en `MINUTOS_CODIGO`.
 */
export async function codigoDeGrupo(ctx: CtxConsultas, puntoId: string, deps: DepsPuntos = {}): Promise<{ ok: true; enlace: string } | { ok: false; error: string }> {
  if (!puedeConfigurar(ctx)) return no(MENSAJES_PUNTO.sinPermiso);
  try {
    const conexion = await (deps.conexion ?? leerConexionTelegram)(ctx.workspaceId);
    if (!conexion) return no(MENSAJES_TELEGRAM.sinConexion);
    const ahora = (deps.ahora ?? (() => new Date()))();
    const codigo = codigoDeVinculo();
    const vence = new Date(ahora.getTime() + MINUTOS_CODIGO * 60_000);
    const ok = await (deps.db ?? dbReal).puntos.ponerCodigo(ctx.workspaceId, puntoId, codigo, vence);
    if (!ok) return no(MENSAJES_PUNTO.noExiste);
    return { ok: true, enlace: `https://t.me/${encodeURIComponent(conexion.botUsername)}?startgroup=${encodeURIComponent(codigo)}` };
  } catch (e) {
    registrar("codigoDeGrupo", e);
    return no(MENSAJES_PUNTO.fallo);
  }
}

export type OpcionesPunto = { equipo: { userId: number; nombre: string }[]; circuitos: { id: string; nombre: string }[] };

/** Las personas del equipo (para elegir responsable) y los flujos activos (para elegir el flujo del punto). */
export async function opcionesDePunto(workspaceId: string): Promise<OpcionesPunto> {
  try {
    const miembros = await prisma.workspaceMembership.findMany({ where: { workspaceId }, select: { userId: true } });
    const ids = [...new Set(miembros.map((m) => m.userId))];
    const [usuarios, circuitos] = await Promise.all([
      ids.length ? prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }) : Promise.resolve([]),
      prisma.fotofficeCircuit.findMany({ where: { workspaceId, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    ]);
    return {
      equipo: usuarios.map((u) => ({ userId: u.id, nombre: etiquetaDeUsuario(u) })).sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" })),
      circuitos: circuitos.map((c) => ({ id: c.id, nombre: c.name })),
    };
  } catch (e) {
    registrar("opcionesDePunto", e);
    return { equipo: [], circuitos: [] };
  }
}
