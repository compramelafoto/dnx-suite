/**
 * Reglas de los recordatorios que prepara Claude y envía el fotógrafo desde el panel.
 * Sin base de datos: reciben los hechos ya leídos y deciden. Se aplican al preparar el
 * borrador y otra vez al enviarlo.
 */

export const MAX_CARACTERES = 600;
export const MAX_PEDIDOS_POR_BORRADOR = 30;
export const DIAS_VIGENCIA_BORRADOR = 7;
export const DIAS_MAX_PEDIDO = 30;
export const HORAS_DESDE_AUTOMATICO = 24;
export const MAX_ENVIOS_POR_DIA = 50;

const MS_HORA = 3_600_000;
const MS_DIA = 24 * MS_HORA;

/** Lo que hace falta saber de cada pedido para decidir. */
export type HechosPedido = {
  id: number;
  /** Dueño del álbum (sólo él puede recordar). */
  albumOwnerId: number;
  status: string;
  isTest: boolean;
  createdAt: Date;
  /** Fecha del recordatorio automático por correo, si salió. */
  automaticoEnviadoAt: Date | null;
  /** Ya recibió un recordatorio manual. */
  manualEnviado: boolean;
  /** El comprador pidió no recibir más recordatorios (o se dio de baja de su cuenta). */
  bajaPedida: boolean;
  /** Hubo una compra posterior del mismo cliente en el mismo álbum. */
  superado: boolean;
  /** Carrito de evento o cobro piloto en curso: un recordatorio invitaría a pagar dos veces. */
  cobroEspecial: boolean;
};

export type MotivoOmision =
  | "no_existe"
  | "ajeno"
  | "pagado"
  | "prueba"
  | "viejo"
  | "superado"
  | "cobro_especial"
  | "ya_recordado"
  | "automatico_reciente"
  | "baja";

export const TEXTO_MOTIVO: Record<MotivoOmision, string> = {
  no_existe: "no existe",
  ajeno: "no es de un álbum tuyo",
  pagado: "ya está pagado o cancelado",
  prueba: "es un pedido de prueba",
  viejo: `tiene más de ${DIAS_MAX_PEDIDO} días`,
  superado: "la persona ya hizo otro pedido en ese álbum",
  cobro_especial: "es parte de un carrito de evento con el pago en curso",
  ya_recordado: "ya recibió un recordatorio tuyo",
  automatico_reciente: `recibió el recordatorio automático hace menos de ${HORAS_DESDE_AUTOMATICO} horas`,
  baja: "pidió no recibir más recordatorios",
};

export function evaluarPedido(
  h: HechosPedido | undefined,
  fotografoId: number,
  ahora: Date,
): { ok: true } | { ok: false; motivo: MotivoOmision } {
  if (!h) return { ok: false, motivo: "no_existe" };
  if (h.albumOwnerId !== fotografoId) return { ok: false, motivo: "ajeno" };
  if (h.status !== "PENDING" && h.status !== "FAILED") return { ok: false, motivo: "pagado" };
  if (h.isTest) return { ok: false, motivo: "prueba" };
  if (ahora.getTime() - h.createdAt.getTime() > DIAS_MAX_PEDIDO * MS_DIA) return { ok: false, motivo: "viejo" };
  if (h.superado) return { ok: false, motivo: "superado" };
  if (h.cobroEspecial) return { ok: false, motivo: "cobro_especial" };
  if (h.manualEnviado) return { ok: false, motivo: "ya_recordado" };
  if (h.bajaPedida) return { ok: false, motivo: "baja" };
  if (h.automaticoEnviadoAt && ahora.getTime() - h.automaticoEnviadoAt.getTime() < HORAS_DESDE_AUTOMATICO * MS_HORA) {
    return { ok: false, motivo: "automatico_reciente" };
  }
  return { ok: true };
}

export type Clasificacion = {
  aptos: number[];
  omitidos: Array<{ id: number; motivo: MotivoOmision }>;
};

export function clasificar(
  ids: number[],
  hechos: Map<number, HechosPedido>,
  fotografoId: number,
  ahora: Date,
): Clasificacion {
  const aptos: number[] = [];
  const omitidos: Clasificacion["omitidos"] = [];
  for (const id of [...new Set(ids)]) {
    const r = evaluarPedido(hechos.get(id), fotografoId, ahora);
    if (r.ok) aptos.push(id);
    else omitidos.push({ id, motivo: r.motivo });
  }
  return { aptos, omitidos };
}

/** «pedido #12 (ya está pagado), pedido #15 (…)» */
export function describirOmitidos(omitidos: Clasificacion["omitidos"]): string {
  return omitidos.map((o) => `pedido #${o.id} (${TEXTO_MOTIVO[o.motivo]})`).join(", ");
}

/**
 * Texto plano del fotógrafo o de Claude: sin enlaces propios (se quitan, para evitar
 * engaños), sin etiquetas, espacios prolijos y hasta 600 caracteres.
 */
export function limpiarMensaje(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, " ")
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, "")
    .replace(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|ar|io|app|link|ly|me|info|co)(?:\/\S*)?\b/gi, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_CARACTERES)
    .trim();
}

export function vencido(d: { status: string; expiresAt: Date }, ahora: Date): boolean {
  return d.status === "PENDING" && d.expiresAt.getTime() <= ahora.getTime();
}

export function venceEl(creado: Date): Date {
  return new Date(creado.getTime() + DIAS_VIGENCIA_BORRADOR * MS_DIA);
}

/** Cuántos envíos le quedan hoy (ventana móvil de 24 h). */
export function cupoRestante(enviadosUltimas24h: number): number {
  return Math.max(0, MAX_ENVIOS_POR_DIA - enviadosUltimas24h);
}
