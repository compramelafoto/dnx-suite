import { ReferralProgram, REFERRAL_PROGRAM_FEE_SHARE } from "@/lib/referral/referral-program";

export type RepartoPiloto = {
  fotografo: number;
  referidor: number;
  organizador: number;
  referidorOrganizador: number;
  plataforma: number;
  /**
   * Parte del recargo de la plataforma que se le paga al organizador para achicar lo que la
   * plataforma le debe de comisiones viejas (ver `deuda-organizador.ts`). Ya está descontada de
   * `plataforma` y va al mismo receptor que `organizador`, pero NO es comisión de la venta:
   * `organizador` sigue siendo exactamente la comisión que registra la contabilidad.
   */
  deudaOrganizador?: number;
  /**
   * Álbum de agencia: lo que Mercado Pago le deposita directo a cada fotógrafo del equipo, sacado
   * de la parte del fotógrafo. `fotografo` queda con lo que cobra la agencia (dueño del álbum).
   */
  equipo?: Array<{ userId: number; receptor: string; pesos: number }>;
  /** Lo que le toca a fotógrafos del equipo sin cuenta conectada: la agencia se lo paga a mano. */
  equipoPendienteManual?: Array<{ userId: number; pesos: number }>;
};

/**
 * Reparto en pesos enteros, con las mismas cuentas que la contabilidad de CLF:
 * - el precio de la foto (total menos el recargo de la plataforma) es la base;
 * - el organizador cobra su porcentaje de la base (redondeado), y el fotógrafo el resto;
 * - el recargo se parte con los referidores según cada programa (los dos pueden coexistir) y
 *   lo que sobra, incluido el peso del redondeo, queda para la plataforma.
 */
export function calcularRepartoPiloto(params: {
  totalPesos: number;
  feePesos: number;
  /**
   * Precio de la foto como lo calcula CLF (`baseFromTotal`). Puede diferir en un peso de
   * `total − recargo` por redondeo; el organizador se calcula sobre éste para coincidir con
   * lo que registra la contabilidad. Si falta, se usa `total − recargo`.
   */
  basePesos?: number;
  hayReferidor: boolean;
  porcentajeOrganizador?: number;
  hayReferidorOrganizador?: boolean;
}): RepartoPiloto {
  const fee = Math.max(0, Math.round(params.feePesos));
  const total = Math.round(params.totalPesos);
  const base = params.basePesos != null ? Math.round(params.basePesos) : total - fee;
  const pct = params.porcentajeOrganizador ?? 0;
  const organizador =
    Number.isFinite(pct) && pct > 0 && base > 0 ? Math.round((base * pct) / 100) : 0;
  const referidor = params.hayReferidor
    ? Math.floor(fee * REFERRAL_PROGRAM_FEE_SHARE[ReferralProgram.PHOTOGRAPHER_REFERRAL])
    : 0;
  const referidorOrganizador = params.hayReferidorOrganizador
    ? Math.floor(fee * REFERRAL_PROGRAM_FEE_SHARE[ReferralProgram.ORGANIZER_REFERRAL])
    : 0;
  return {
    fotografo: total - fee - organizador,
    referidor,
    organizador,
    referidorOrganizador,
    plataforma: fee - referidor - referidorOrganizador,
  };
}

/**
 * Lo que la plataforma se guarda siempre, como fracción del total pagado: en el cobro dividido
 * la comisión de Mercado Pago la absorbe el dueño de la orden (la plataforma), así que su parte
 * nunca puede quedar en cero. 8 % cubre la tarifa de acreditación al instante con IVA (≈ 7,6 %).
 */
export const RESERVA_COSTO_MP_SOBRE_TOTAL = 0.08;

/**
 * Pasa al organizador lo que le queda a la plataforma en esta venta después de reservar el costo
 * de Mercado Pago, sin superar el saldo que se le debe. Sólo aplica si el organizador cobra en
 * esta venta (`organizador > 0`): si no tiene receptor en la orden, no hay a dónde mandárselo.
 */
export function aplicarDeudaOrganizador(
  reparto: RepartoPiloto,
  saldoPesos: number,
  totalPesos: number,
): RepartoPiloto {
  const saldo = Number.isFinite(saldoPesos) ? Math.max(0, Math.floor(saldoPesos)) : 0;
  if (saldo <= 0 || reparto.organizador <= 0) return reparto;
  const reserva = Math.ceil(Math.max(0, totalPesos) * RESERVA_COSTO_MP_SOBRE_TOTAL);
  const disponible = reparto.plataforma - reserva;
  if (!(disponible > 0)) return reparto;
  const deuda = Math.min(disponible, saldo);
  return { ...reparto, plataforma: reparto.plataforma - deuda, deudaOrganizador: deuda };
}
