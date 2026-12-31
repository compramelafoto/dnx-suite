import "server-only";
import { prisma } from "@repo/db";
import { esFechaValida, hoyArgentina } from "../equipo/fechas";

/**
 * Configuración de «Mi día» (Equipo → «Mi día»): el interruptor, a quién va lo que no tiene a
 * nadie (respaldo), quién hace postventa y estudio, y las tareas fijas de cada semana.
 *
 * Quien llama ya comprobó que es dueño o administrador del espacio: estas funciones sólo validan
 * los datos y que cada persona nombrada sea del espacio. Devuelven el error en español.
 */

export type CtxAjustesMiDia = { workspaceId: string };
export type Resultado = { ok: true } | { ok: false; error: string };

/** Los roles que se asignan a una persona fija del equipo. */
export const ROLES_DEL_EQUIPO = ["POSTVENTA", "ESTUDIO"] as const;
export type RolDelEquipo = (typeof ROLES_DEL_EQUIPO)[number];

/** Quién puede hacer una tarea fija: sin trabajo detrás no hay vendedora, punto ni participantes. */
export const ROLES_DE_TAREA_FIJA = ["POSTVENTA", "ESTUDIO", "PERSONA"] as const;
export type RolDeTareaFija = (typeof ROLES_DE_TAREA_FIJA)[number];

export type AjustesMiDia = {
  encendido: boolean;
  /** "AAAA-MM-DD" del primer encendido; no cambia al apagar y volver a prender. */
  encendidoDesde: string | null;
  respaldoUserId: number | null;
  /** Interruptor «Agentes con responsable». */
  agentesEncendido: boolean;
  roles: Record<RolDelEquipo, number | null>;
};

export type TareaFija = {
  id: string;
  title: string;
  diaSemana: number;
  horaMin: number;
  desde: string;
  rol: string | null;
  rolUserId: number | null;
  activa: boolean;
};

export type DatosTareaFija = {
  id?: string;
  title: string;
  diaSemana: number;
  horaMin: number;
  desde: string;
  rol: string;
  rolUserId: number | null;
  activa: boolean;
};

export const NO_ES_DEL_EQUIPO = "Esa persona no es del equipo.";
const TITULO_MAX = 200;

/** Columna `@db.Date` ↔ "AAAA-MM-DD". */
const aColumna = (fecha: string) => new Date(`${fecha}T00:00:00.000Z`);
const deColumna = (d: Date) => d.toISOString().slice(0, 10);

const esRolDelEquipo = (r: string): r is RolDelEquipo => (ROLES_DEL_EQUIPO as readonly string[]).includes(r);
const esRolDeTareaFija = (r: string): r is RolDeTareaFija => (ROLES_DE_TAREA_FIJA as readonly string[]).includes(r);

export async function esDelEspacio(workspaceId: string, userId: number): Promise<boolean> {
  const m = await prisma.workspaceMembership.findUnique({
    where: { userId_workspaceId: { userId, workspaceId } },
    select: { id: true },
  });
  return m !== null;
}

export async function leerAjustesMiDia(workspaceId: string): Promise<AjustesMiDia> {
  const [ajustes, roles] = await Promise.all([
    prisma.fotofficeMiDiaAjustes.findUnique({
      where: { workspaceId },
      select: { encendido: true, encendidoDesde: true, respaldoUserId: true, agentesEncendido: true },
    }),
    prisma.fotofficeRolEquipo.findMany({ where: { workspaceId }, select: { rol: true, userId: true } }),
  ]);
  const porRol = new Map(roles.map((r) => [r.rol, r.userId]));
  return {
    encendido: ajustes?.encendido ?? false,
    encendidoDesde: ajustes?.encendidoDesde ? deColumna(ajustes.encendidoDesde) : null,
    respaldoUserId: ajustes?.respaldoUserId ?? null,
    agentesEncendido: ajustes?.agentesEncendido ?? false,
    roles: { POSTVENTA: porRol.get("POSTVENTA") ?? null, ESTUDIO: porRol.get("ESTUDIO") ?? null },
  };
}

/**
 * Si los agentes con responsable valen: el interruptor de agentes prendido Y «Mi día» encendido
 * (con su fecha). Sin «Mi día» nadie ve «Para aprobar» ni corre su cron, así que las propuestas
 * siguen yendo a Daniel. Es la única regla: la usan el canal, el webhook, «Para aprobar», Saludos
 * y el aviso de lo vencido.
 */
export function agentesVigentes(a: Pick<AjustesMiDia, "encendido" | "encendidoDesde" | "agentesEncendido">): boolean {
  return a.encendido && a.encendidoDesde !== null && a.agentesEncendido;
}

export async function agentesVigentesEn(workspaceId: string): Promise<boolean> {
  return agentesVigentes(await leerAjustesMiDia(workspaceId));
}

/**
 * Guarda los interruptores y el respaldo; lo que no viene queda como estaba. La primera vez que se
 * prende «Mi día» fija `encendidoDesde` con el día argentino de hoy; después esa fecha no se toca
 * más (ni al apagar ni al volver a prender).
 */
export async function guardarAjustesMiDia(
  ctx: CtxAjustesMiDia,
  datos: { encendido?: boolean; respaldoUserId?: number | null; agentesEncendido?: boolean },
): Promise<Resultado> {
  const { workspaceId } = ctx;
  const { encendido, respaldoUserId, agentesEncendido } = datos;
  if (respaldoUserId != null && !(await esDelEspacio(workspaceId, respaldoUserId))) {
    return { ok: false, error: NO_ES_DEL_EQUIPO };
  }
  await prisma.$transaction(async (tx) => {
    const antes = await tx.fotofficeMiDiaAjustes.findUnique({ where: { workspaceId }, select: { encendidoDesde: true } });
    const encendidoDesde = antes?.encendidoDesde ?? (encendido ? aColumna(hoyArgentina()) : null);
    const cambios = {
      encendidoDesde,
      ...(encendido === undefined ? {} : { encendido }),
      ...(respaldoUserId === undefined ? {} : { respaldoUserId }),
      ...(agentesEncendido === undefined ? {} : { agentesEncendido }),
    };
    await tx.fotofficeMiDiaAjustes.upsert({
      where: { workspaceId },
      create: { workspaceId, ...cambios },
      update: cambios,
    });
  });
  return { ok: true };
}

/**
 * Cambia la persona de un rol (o lo deja sin nadie con `null`) y le pasa a la nueva las tareas
 * ABIERTAS (sin hecha ni «no aplica») con ese rol que tenía la anterior. Si nadie tenía el rol,
 * le pasa las de ese rol que habían caído en el respaldo o quedado sin nadie. Las hechas y las
 * que alguien reasignó a otra persona no se tocan. Dejar el rol sin nadie no mueve tareas.
 */
export async function cambiarRol(ctx: CtxAjustesMiDia, rol: string, userId: number | null): Promise<Resultado> {
  const { workspaceId } = ctx;
  if (!esRolDelEquipo(rol)) return { ok: false, error: "Ese rol no existe." };
  if (userId !== null && !(await esDelEspacio(workspaceId, userId))) return { ok: false, error: NO_ES_DEL_EQUIPO };

  await prisma.$transaction(async (tx) => {
    const anterior = await tx.fotofficeRolEquipo.findUnique({ where: { workspaceId_rol: { workspaceId, rol } }, select: { userId: true } });
    if ((anterior?.userId ?? null) === userId) return;
    if (userId === null) {
      await tx.fotofficeRolEquipo.deleteMany({ where: { workspaceId, rol } });
      return;
    }
    await tx.fotofficeRolEquipo.upsert({
      where: { workspaceId_rol: { workspaceId, rol } },
      create: { workspaceId, rol, userId },
      update: { userId },
    });

    let deQuien: { assigneeUserId: number } | { OR: { assigneeUserId: number | null }[] };
    if (anterior) {
      deQuien = { assigneeUserId: anterior.userId };
    } else {
      const ajustes = await tx.fotofficeMiDiaAjustes.findUnique({ where: { workspaceId }, select: { respaldoUserId: true } });
      const respaldo = ajustes?.respaldoUserId ?? null;
      deQuien = { OR: respaldo === null ? [{ assigneeUserId: null }] : [{ assigneeUserId: null }, { assigneeUserId: respaldo }] };
    }
    await tx.fotofficeTask.updateMany({
      where: { workspaceId, rol, doneAt: null, noAplicaAt: null, ...deQuien },
      data: { assigneeUserId: userId },
    });
  });
  return { ok: true };
}

/** Valida una tarea fija. Null si está bien. */
function errorDeTareaFija(d: DatosTareaFija): string | null {
  const title = d.title.trim();
  if (title.length === 0) return "Escribí qué hay que hacer.";
  if (title.length > TITULO_MAX) return `El título puede tener hasta ${TITULO_MAX} caracteres.`;
  if (!Number.isInteger(d.diaSemana) || d.diaSemana < 0 || d.diaSemana > 6) return "El día no es válido.";
  if (!Number.isInteger(d.horaMin) || d.horaMin < 0 || d.horaMin > 1439) return "La hora no es válida.";
  if (!esFechaValida(d.desde)) return "La fecha de inicio no es válida.";
  if (!esRolDeTareaFija(d.rol)) return "Elegí quién la hace: postventa, estudio o una persona.";
  if (d.rol === "PERSONA" && d.rolUserId === null) return "Elegí la persona que la hace.";
  return null;
}

/** Da de alta (sin `id`) o edita una tarea fija del espacio. `activa = false` la pone en pausa. */
export async function guardarTareaFija(ctx: CtxAjustesMiDia, d: DatosTareaFija): Promise<Resultado> {
  const { workspaceId } = ctx;
  const error = errorDeTareaFija(d);
  if (error) return { ok: false, error };
  const rolUserId = d.rol === "PERSONA" ? d.rolUserId : null;
  if (rolUserId !== null && !(await esDelEspacio(workspaceId, rolUserId))) return { ok: false, error: NO_ES_DEL_EQUIPO };

  const datos = {
    title: d.title.trim(),
    diaSemana: d.diaSemana,
    horaMin: d.horaMin,
    desde: aColumna(d.desde),
    rol: d.rol,
    rolUserId,
    activa: d.activa,
  };
  if (d.id === undefined) {
    await prisma.fotofficeTareaFija.create({ data: { workspaceId, ...datos } });
    return { ok: true };
  }
  const r = await prisma.fotofficeTareaFija.updateMany({ where: { id: d.id, workspaceId }, data: datos });
  return r.count === 1 ? { ok: true } : { ok: false, error: "Esa tarea fija no existe." };
}

export async function listarTareasFijas(workspaceId: string): Promise<TareaFija[]> {
  const filas = await prisma.fotofficeTareaFija.findMany({
    where: { workspaceId },
    select: { id: true, title: true, diaSemana: true, horaMin: true, desde: true, rol: true, rolUserId: true, activa: true },
    orderBy: [{ diaSemana: "asc" }, { horaMin: "asc" }, { createdAt: "asc" }],
  });
  return filas.map((f) => ({ ...f, desde: deColumna(f.desde) }));
}
