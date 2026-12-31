import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { puedeEnContexto } from "@/lib/access/policy";
import { hasModuleLevel } from "@/lib/permissions/module-access";
import { SERVICE_LEADS_MODULE_KEY } from "@/lib/service-leads/constants";
import type { CtxConsultas } from "./catalogo";

/**
 * Ajustes del aviso de consulta nueva (spec §3.4, pestaña Avisos): una fila por organización.
 * Sin fila valen los de fábrica: sin responsable (avisa al dueño), con correo y con tarea.
 */
export type AjustesConsultas = {
  /** Responsable de las consultas nuevas; null = el dueño. */
  responsableUserId: number | null;
  notificarCorreo: boolean;
  crearTarea: boolean;
  /** Eventos que se pueden cubrir el mismo día (semáforo de fechas). */
  eventosPorDia: number;
  /** Las consultas de eventos que deja el bot: a la responsable, o disponibles para que las tome el equipo. */
  consultasEventos: ModoEventos;
  /** Porcentaje del total del pedido que gana quien vendió el evento (0 a 50). */
  comisionVentaEventoPct: number;
};

export const MODOS_EVENTOS = ["RESPONSABLE", "DISPONIBLES"] as const;
export type ModoEventos = (typeof MODOS_EVENTOS)[number];
export const COMISION_EVENTO_MAXIMA = 50;

export const AJUSTES_DE_FABRICA: AjustesConsultas = {
  responsableUserId: null, notificarCorreo: true, crearTarea: true, eventosPorDia: 1, consultasEventos: "RESPONSABLE", comisionVentaEventoPct: 10,
};

const esModoEventos = (v: unknown): v is ModoEventos => (MODOS_EVENTOS as readonly unknown[]).includes(v);

export const MENSAJES_AJUSTES = {
  sinPermiso: "Sólo un administrador puede configurar las consultas.",
  datosInvalidos: "Los datos no son válidos.",
  responsable: "El responsable tiene que ser alguien del equipo con permiso para gestionar Consultas.",
  eventosPorDia: "Los eventos por día tienen que ser un número entre 1 y 20.",
  consultasEventos: "Elegí qué pasa con las consultas de eventos.",
  comisionVentaEventoPct: "La comisión por venta de evento tiene que ser un número entero entre 0 y 50.",
} as const;

export type DepsAjustes = {
  /** ¿Tiene "Gestionar" en Consultas? Inyectable en las pruebas; por omisión, los niveles de main. */
  tieneGestionar?: (userId: number, workspaceId: string) => Promise<boolean>;
  /** Dentro de una transacción, su `tx` (para leer el equipo con ella). */
  db?: Prisma.TransactionClient | typeof prisma;
};

const tieneGestionarPorDefecto = (userId: number, workspaceId: string) =>
  hasModuleLevel(userId, workspaceId, SERVICE_LEADS_MODULE_KEY, "MANAGE");

type FilaAjustes = {
  defaultOwnerUserId: number | null;
  notifyEmail: boolean;
  createTask: boolean;
  eventsPerDay: number | null;
  consultasEventos?: string | null;
  comisionVentaEventoPct?: number | null;
};

export async function leerAjustes(workspaceId: string): Promise<AjustesConsultas> {
  // Cast por las dos columnas de ventas de eventos (el cliente de Prisma local puede estar generado sin ellas); la migración tiene que estar aplicada antes del deploy.
  const f = (await prisma.fotofficeConsultaAjustes.findUnique({
    where: { workspaceId },
    select: { defaultOwnerUserId: true, notifyEmail: true, createTask: true, eventsPerDay: true, consultasEventos: true, comisionVentaEventoPct: true } as Prisma.FotofficeConsultaAjustesSelect,
  })) as FilaAjustes | null;
  if (!f) return { ...AJUSTES_DE_FABRICA };
  return {
    responsableUserId: f.defaultOwnerUserId,
    notificarCorreo: f.notifyEmail,
    crearTarea: f.createTask,
    eventosPorDia: f.eventsPerDay ?? 1,
    consultasEventos: esModoEventos(f.consultasEventos) ? f.consultasEventos : AJUSTES_DE_FABRICA.consultasEventos,
    comisionVentaEventoPct: f.comisionVentaEventoPct ?? AJUSTES_DE_FABRICA.comisionVentaEventoPct,
  };
}

/** ¿Puede ser responsable de consultas? Del equipo del workspace y con "Gestionar" en Consultas. */
export async function puedeSerResponsable(workspaceId: string, userId: unknown, deps: DepsAjustes = {}): Promise<boolean> {
  if (typeof userId !== "number" || !Number.isSafeInteger(userId) || userId <= 0) return false;
  const miembro = await (deps.db ?? prisma).workspaceMembership.findFirst({ where: { userId, workspaceId }, select: { id: true } });
  if (!miembro) return false;
  return (deps.tieneGestionar ?? tieneGestionarPorDefecto)(userId, workspaceId);
}

/**
 * Guarda los ajustes. Exige `configurar`; el responsable se valida contra el equipo. Los opcionales
 * (eventos por día, modo y comisión de eventos) que no vienen no se tocan (formularios viejos).
 */
export async function guardarAjustes(
  ctx: CtxConsultas,
  datos: {
    responsableUserId: unknown;
    notificarCorreo: unknown;
    crearTarea: unknown;
    eventosPorDia?: unknown;
    consultasEventos?: unknown;
    comisionVentaEventoPct?: unknown;
  },
  deps: DepsAjustes = {},
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!puedeEnContexto(ctx, "configurar")) return { ok: false, error: MENSAJES_AJUSTES.sinPermiso };
  if (!datos || typeof datos !== "object") return { ok: false, error: MENSAJES_AJUSTES.datosInvalidos };
  if (typeof datos.notificarCorreo !== "boolean" || typeof datos.crearTarea !== "boolean") {
    return { ok: false, error: MENSAJES_AJUSTES.datosInvalidos };
  }
  const responsable = datos.responsableUserId ?? null;
  if (responsable !== null && !(await puedeSerResponsable(ctx.workspaceId, responsable, deps))) {
    return { ok: false, error: MENSAJES_AJUSTES.responsable };
  }
  // Sin el dato (formularios viejos), el tope que ya tenía no se toca.
  const eventos = datos.eventosPorDia;
  if (eventos !== undefined && (typeof eventos !== "number" || !Number.isInteger(eventos) || eventos < 1 || eventos > 20)) {
    return { ok: false, error: MENSAJES_AJUSTES.eventosPorDia };
  }
  const modo = datos.consultasEventos;
  if (modo !== undefined && !esModoEventos(modo)) return { ok: false, error: MENSAJES_AJUSTES.consultasEventos };
  const pct = datos.comisionVentaEventoPct;
  if (pct !== undefined && (typeof pct !== "number" || !Number.isInteger(pct) || pct < 0 || pct > COMISION_EVENTO_MAXIMA)) {
    return { ok: false, error: MENSAJES_AJUSTES.comisionVentaEventoPct };
  }
  // Cast por las columnas de ventas de eventos (el cliente de Prisma local puede estar generado sin ellas); la migración tiene que estar aplicada antes del deploy.
  const valores = {
    defaultOwnerUserId: responsable as number | null,
    notifyEmail: datos.notificarCorreo,
    createTask: datos.crearTarea,
    ...(eventos !== undefined ? { eventsPerDay: eventos } : {}),
    ...(modo !== undefined ? { consultasEventos: modo } : {}),
    ...(pct !== undefined ? { comisionVentaEventoPct: pct } : {}),
  };
  try {
    await prisma.fotofficeConsultaAjustes.upsert({
      where: { workspaceId: ctx.workspaceId },
      create: { workspaceId: ctx.workspaceId, ...valores } as Prisma.FotofficeConsultaAjustesUncheckedCreateInput,
      update: valores as Prisma.FotofficeConsultaAjustesUncheckedUpdateInput,
      select: { id: true },
    });
  } catch (e) {
    // Dos pestañas guardaron la primera vez a la vez: el único frena a una; gana la última.
    if ((e as { code?: unknown } | null)?.code !== "P2002") throw e;
    await prisma.fotofficeConsultaAjustes.updateMany({ where: { workspaceId: ctx.workspaceId }, data: valores as Prisma.FotofficeConsultaAjustesUncheckedUpdateManyInput });
  }
  return { ok: true };
}
