/** Reglas puras de la bandeja «Para revisar» y del criterio con que entra un proyecto migrado. */

export const DECISIONES_REVISION = ["ENTREGADO", "PENDIENTE", "CANCELADO"] as const;
export type DecisionRevision = (typeof DECISIONES_REVISION)[number];

export function decisionValida(v: unknown): v is DecisionRevision {
  return typeof v === "string" && (DECISIONES_REVISION as readonly string[]).includes(v);
}

/** Días sin evento (o sin movimiento) a partir de los cuales un proyecto abierto va a la bandeja. */
export const DIAS_PARA_REVISAR = 60;

/**
 * Fecha de cierre: sin fecha, `ahora`; con "aaaa-mm-dd" válido y no futuro, ese día al mediodía
 * de Buenos Aires (15:00 UTC). null si vino algo inválido.
 */
export function fechaDeCierre(fecha: unknown, ahora: Date): Date | null {
  if (fecha === undefined || fecha === null || fecha === "") return ahora;
  if (typeof fecha !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return null;
  const d = new Date(`${fecha}T15:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== fecha || d.getTime() > ahora.getTime() + 86_400_000) return null;
  return d;
}

/** Vencimiento de una etapa que empieza `desde`: `dias` después, o null si la etapa no vence. */
export function vencimientoDesde(desde: Date, dias: number): Date | null {
  return dias > 0 ? new Date(desde.getTime() + dias * 86_400_000) : null;
}

/**
 * ¿Un proyecto abierto que se migra va a «Para revisar»? Sí si su evento fue hace más de 60 días;
 * sin evento, si su último movimiento fue hace más de 60 días. `evento` es "aaaa-mm-dd".
 */
export function vaARevisar(evento: string | null, ultimoMovimiento: Date | null, ahora: Date): boolean {
  const limite = ahora.getTime() - DIAS_PARA_REVISAR * 86_400_000;
  if (evento) return new Date(`${evento}T23:59:59.000Z`).getTime() < limite;
  return ultimoMovimiento !== null && ultimoMovimiento.getTime() < limite;
}

/** Una fila de la bandeja «Para revisar» (la arma `revisar`). */
export type FilaRevisar = {
  id: string;
  numero: string;
  nombre: string;
  cliente: string;
  flujo: string;
  etapa: string | null;
  evento: string | null;
  ultimoMovimiento: string;
  suspendido: boolean;
};
