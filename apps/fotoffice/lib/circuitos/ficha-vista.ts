/**
 * Piezas PURAS de la ficha de un registro con recorrido: cómo se cuenta cada paso del historial
 * y qué tareas se muestran. Sin base ni `server-only`: las usan el servidor y las pruebas.
 */
import { ETIQUETA_EVENTO, ETIQUETA_SALIDA } from "./constantes";

export const SISTEMA = "Sistema";
export const ETAPA_BORRADA = "Etapa borrada";
export const AVISO_DESDE_HOY = "Los plazos se calcularon desde hoy porque la etapa está vencida.";
export const AVANZO_CON_PENDIENTES = "avanzó con tareas pendientes";

export type ClasePaso = "inicio" | "movimiento" | "cierre" | "vencimiento";

export type PasoCrudo = {
  id: string;
  fromStageId: string | null;
  toStageId: string | null;
  outcome: string | null;
  note: string | null;
  auto: boolean;
  event: string | null;
  forcedWithPendingTasks: boolean;
  actorLabel: string;
  createdAt: Date;
};

export type PasoVista = {
  id: string;
  /** ISO. */
  fecha: string;
  clase: ClasePaso;
  /** "Sistema" si fue automático; si no, quien lo hizo. */
  quien: string;
  /** Qué lo disparó, si fue un evento ("Llegó una consulta nueva"). */
  evento: string | null;
  de: string | null;
  a: string | null;
  nota: string | null;
  forzada: boolean;
};

/**
 * Cómo se cuenta un paso: un paso de una etapa a sí misma es un cambio de vencimiento (la nota
 * dice "Vencimiento cambiado…"); sin etapa de origen es la entrada al circuito; con resultado,
 * el cierre. Una etapa que ya no existe se nombra "Etapa borrada".
 */
export function describirPaso(p: PasoCrudo, nombres: ReadonlyMap<string, string>): PasoVista {
  const nombre = (id: string | null) => (id === null ? null : (nombres.get(id) ?? ETAPA_BORRADA));
  const clase: ClasePaso =
    p.outcome !== null
      ? "cierre"
      : p.fromStageId !== null && p.fromStageId === p.toStageId
        ? "vencimiento"
        : p.fromStageId === null
          ? "inicio"
          : "movimiento";
  const evento = p.event && Object.hasOwn(ETIQUETA_EVENTO, p.event) ? ETIQUETA_EVENTO[p.event as keyof typeof ETIQUETA_EVENTO] : null;
  return {
    id: p.id,
    fecha: p.createdAt.toISOString(),
    clase,
    quien: p.auto ? SISTEMA : p.actorLabel,
    evento: p.auto ? evento : null,
    de: clase === "inicio" ? null : nombre(p.fromStageId),
    a: clase === "cierre" ? (ETIQUETA_SALIDA[p.outcome!] ?? p.outcome) : nombre(p.toStageId),
    nota: p.note,
    forzada: p.forcedWithPendingTasks,
  };
}

export type TareaCruda = {
  id: string;
  title: string;
  dueAt: Date | null;
  doneAt: Date | null;
  required: boolean;
  stageId: string | null;
  /** Quién la tiene a cargo (opcional: sólo lo leen las fichas que lo muestran). */
  assigneeUserId?: number | null;
  /** Marcada «No aplica» en «Mi día»: cuenta como resuelta. */
  noAplicaAt?: Date | null;
  /** Viene de una tarea modelo anclada de «Mi día»: no tiene etapa, pero no es agregada a mano. */
  templateId?: string | null;
};

export type TareaFicha = {
  id: string;
  titulo: string;
  /** ISO. */
  vence: string | null;
  vencida: boolean;
  hecha: boolean;
  obligatoria: boolean;
  /** Nombre de la etapa de la que viene; null = agregada a mano. */
  etapa: string | null;
  suelta: boolean;
  /** Pendiente que quedó de una etapa por la que ya pasó. */
  deEtapaAnterior: boolean;
  /** Quién la tiene a cargo; null = nadie. */
  responsableId: number | null;
  /** Marcada «No aplica»: se muestra resuelta (`hecha`). */
  noAplica: boolean;
};

/**
 * Las tareas que muestra la ficha: todas las de la etapa actual, todas las agregadas a mano y
 * las pendientes de etapas anteriores (las hechas de etapas anteriores ya no importan). Con el
 * recorrido cerrado (`etapaActualId = null`) quedan las sueltas y las pendientes.
 */
export function tareasVisibles(
  tareas: TareaCruda[],
  etapaActualId: string | null,
  nombres: ReadonlyMap<string, string>,
  ahora: Date,
): TareaFicha[] {
  // «No aplica» cuenta como resuelta, igual que una hecha.
  const resuelta = (t: TareaCruda) => t.doneAt !== null || (t.noAplicaAt ?? null) !== null;
  return tareas
    .filter((t) => t.stageId === null || t.stageId === etapaActualId || !resuelta(t))
    .map((t) => ({
      id: t.id,
      titulo: t.title,
      vence: t.dueAt ? t.dueAt.toISOString() : null,
      vencida: !resuelta(t) && t.dueAt !== null && t.dueAt.getTime() < ahora.getTime(),
      hecha: resuelta(t),
      obligatoria: t.required,
      etapa: t.stageId === null ? null : (nombres.get(t.stageId) ?? ETAPA_BORRADA),
      suelta: t.stageId === null && (t.templateId ?? null) === null,
      deEtapaAnterior: t.stageId !== null && t.stageId !== etapaActualId,
      responsableId: t.assigneeUserId ?? null,
      noAplica: t.doneAt === null && (t.noAplicaAt ?? null) !== null,
    }));
}

/** Fin del día (Buenos Aires) de una fecha "AAAA-MM-DD" elegida en la ficha; null si no es válida. */
export function finDelDiaElegido(ymd: string): Date | null {
  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(ymd)) return null;
  if (!new Date(`${ymd}T00:00:00Z`).toISOString().startsWith(ymd)) return null;
  return new Date(`${ymd}T23:59:59.999-03:00`);
}

/** Valores con los que arranca el formulario de vencimiento: la fecha (AR) del vencimiento actual. */
export function valoresDeVencimiento(stageDueAt: string | null): { fecha: string; sin: boolean } {
  if (!stageDueAt) return { fecha: "", sin: true };
  const d = new Date(stageDueAt);
  if (Number.isNaN(d.getTime())) return { fecha: "", sin: true };
  const fecha = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  return { fecha, sin: false };
}

/** Clave del recorrido en la ficha: cambia al moverlo, así sus formularios arrancan de nuevo. */
export function claveDeRecorrido(r: { id: string; enteredStageAt: string; stageDueAt: string | null }): string {
  return `${r.id}:${r.enteredStageAt}:${r.stageDueAt ?? ""}`;
}

/**
 * Tilde optimista: vale sólo mientras el dato del servidor sea el mismo sobre el que se tildó.
 * Cuando llegan datos nuevos (distinto `base`), manda el servidor.
 */
export type Tilde = { valor: boolean; base: boolean };
export function tildeVisible(servidor: boolean, tilde: Tilde | undefined): boolean {
  return tilde && tilde.base === servidor ? tilde.valor : servidor;
}
