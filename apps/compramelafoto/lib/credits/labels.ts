/** Textos de la billetera de créditos (montos y movimientos), en castellano. */
import type { CreditCurrency } from "./ledger";

/** Monto en centavos → "$ 1.500" (pesos) o "US$ 15,00" (dólares). */
export function formatCredits(minor: number, currency: CreditCurrency | string): string {
  const value = minor / 100;
  if (currency === "ARS") {
    const whole = Number.isInteger(value);
    return new Intl.NumberFormat("es-AR", {
      style: "currency",
      currency: "ARS",
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(value);
  }
  return new Intl.NumberFormat("es-AR", { style: "currency", currency: "USD" }).format(value);
}

const NAMES: Record<string, string> = {
  PURCHASE: "Compra de créditos",
  ADVANCE: "Adelanto",
  ADVANCE_REPAID: "Devolución del adelanto",
  ADVANCE_GIFTED: "Adelanto regalado",
  COMMISSION: "Comisión de venta",
  SERVICE: "Servicio",
  REFERRAL: "Referido",
  BONUS: "Bono",
  COMPENSATION: "Compensación",
  EXPIRATION: "Vencimiento",
  REFUND: "Devolución de compra",
  COMMISSION_REFUND: "Devolución de comisión",
  ADJUSTMENT: "Ajuste",
};

export function creditTypeName(type: string): string {
  return NAMES[type] ?? "Movimiento";
}

export type CreditMovementForLabel = {
  type: string;
  currency: string;
  amountMinor: number;
  orderId: number | null;
  note: string | null;
};

/** "Bono: premio del sorteo (+ $ 2.000)". La nota sólo se muestra si es texto, no datos. */
export function creditMovementLabel(m: CreditMovementForLabel): string {
  const sign = m.amountMinor > 0 ? "+ " : m.amountMinor < 0 ? "− " : "";
  const amount = `${sign}${formatCredits(Math.abs(m.amountMinor), m.currency)}`;
  const note = m.note && !m.note.trim().startsWith("{") ? m.note.trim() : "";
  const order = m.orderId != null ? ` pedido #${m.orderId}` : "";
  const detail = note ? `: ${note}` : "";
  return `${creditTypeName(m.type)}${order}${detail} (${amount})`;
}
