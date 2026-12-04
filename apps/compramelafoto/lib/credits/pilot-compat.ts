/**
 * Traducción entre el libro nuevo de créditos (`ClfCreditMovement`) y la forma de movimiento que
 * usa el piloto internacional (`ClfIntlWalletMovement`). Reglas puras, sin base de datos.
 *
 * El piloto llama "TOPUP" a la recarga; el libro nuevo la llama "PURCHASE". El resto de los tipos
 * del piloto (ADVANCE, ADVANCE_REPAID, COMMISSION, ADJUSTMENT) se llaman igual.
 */

export type PilotMovement = {
  id: string;
  userId: number;
  type: string;
  amountUsdCents: number;
  orderId: number | null;
  externalRef: string | null;
  localCurrency: string | null;
  localAmount: number | null;
  fxUnitsPerUsd: string | null;
  fxRateId: string | null;
  note: string | null;
  createdByUserId: number | null;
  createdAt: Date;
};

export type CreditMovementRow = {
  id: string;
  userId: number;
  currency: string;
  amountMinor: number;
  bucket: string;
  type: string;
  expiresAt: Date | null;
  orderId: number | null;
  externalRef: string | null;
  serviceRef: string | null;
  localCurrency: string | null;
  localAmount: number | null;
  fxUnitsPerUsd: string | null;
  fxRateId: string | null;
  note: string | null;
  createdByUserId: number | null;
  createdAt: Date;
};

export function creditTypeFromPilot(type: string): string {
  return type === "TOPUP" ? "PURCHASE" : type;
}

export function pilotTypeFromCredit(type: string): string {
  return type === "PURCHASE" ? "TOPUP" : type;
}

/** Fila del libro nuevo → forma que esperan las pantallas y servicios del piloto. */
export function toPilotMovement(row: CreditMovementRow): PilotMovement {
  return {
    id: row.id,
    userId: row.userId,
    type: pilotTypeFromCredit(row.type),
    amountUsdCents: row.amountMinor,
    orderId: row.orderId,
    externalRef: row.externalRef,
    localCurrency: row.localCurrency,
    localAmount: row.localAmount,
    fxUnitsPerUsd: row.fxUnitsPerUsd,
    fxRateId: row.fxRateId,
    note: row.note,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt,
  };
}

/**
 * Fila vieja del piloto → datos para crear en el libro nuevo (copia única).
 * Conserva la referencia externa original (captureId de PayPal, `advance:mp:…`) para que la
 * protección contra duplicados siga funcionando después de la copia; si no tenía, usa
 * `intl:<id viejo>` para que la copia se pueda repetir sin duplicar.
 */
export function creditDataFromPilot(old: PilotMovement) {
  return {
    userId: old.userId,
    currency: "USD",
    amountMinor: old.amountUsdCents,
    bucket: "PURCHASED",
    type: creditTypeFromPilot(old.type),
    expiresAt: null,
    orderId: old.orderId,
    externalRef: old.externalRef ?? `intl:${old.id}`,
    localCurrency: old.localCurrency,
    localAmount: old.localAmount,
    fxUnitsPerUsd: old.fxUnitsPerUsd,
    fxRateId: old.fxRateId,
    note: old.note,
    createdByUserId: old.createdByUserId,
    createdAt: old.createdAt,
  };
}
