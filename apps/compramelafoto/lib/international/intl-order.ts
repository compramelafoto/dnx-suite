import { INTL_COMMISSION_PERCENT } from "./pilot";
import { minorUnitDigits } from "./money";
import type { IntlCollectionProvider } from "./collection-secret";

/** Monedas que Mercado Pago cobra sin decimales: el total tiene que quedar en unidades enteras. */
const MP_WHOLE_UNIT_CURRENCIES = new Set(["CLP", "COP"]);

export const INTL_SNAPSHOT_KEY = "intlV1";

/** Un álbum en otra moneda que no sea pesos va por el camino internacional. Vacío = pesos. */
export function shouldUseIntlFlow(albumCurrency: string | null | undefined): boolean {
  const c = (albumCurrency ?? "").trim();
  return c !== "" && c !== "ARS";
}

export function mpRequiresWholeUnits(currency: string): boolean {
  return MP_WHOLE_UNIT_CURRENCIES.has(currency);
}

/** Redondea un monto guardado a unidades enteras de la moneda (ej. COP guarda centavos). */
export function roundToWholeUnits(stored: number, currency: string): number {
  const step = 10 ** minorUnitDigits(currency);
  return Math.round(stored / step) * step;
}

/**
 * Subtotal del fotógrafo + 15 % de comisión, en la unidad guardada de la moneda.
 * En COP y CLP la comisión se redondea a unidades enteras para que Mercado Pago acepte el total.
 */
export function computeIntlTotalsFromSubtotal(subtotalStored: number, currency: string): {
  subtotalStored: number;
  commissionStored: number;
  totalStored: number;
} {
  const raw = Math.round((subtotalStored * INTL_COMMISSION_PERCENT) / 100);
  const commissionStored = MP_WHOLE_UNIT_CURRENCIES.has(currency) ? roundToWholeUnits(raw, currency) : raw;
  return { subtotalStored, commissionStored, totalStored: subtotalStored + commissionStored };
}

/** Precio por foto × cantidad de fotos, + 15 % de comisión. */
export function computeIntlDigitalTotals(params: { unitPriceStored: number; photoCount: number; currency: string }): {
  subtotalStored: number;
  commissionStored: number;
  totalStored: number;
} {
  return computeIntlTotalsFromSubtotal(params.unitPriceStored * params.photoCount, params.currency);
}

export type IntlSaleBlock =
  | "NOT_PILOT"
  | "EVENT_ALBUM"
  | "NO_MP"
  | "MP_COUNTRY_MISMATCH"
  | "NO_BALANCE"
  | "NO_FX"
  | "NOT_DIGITAL_ONLY"
  | "NO_PRICE";

export function canSellIntl(input: {
  pilot: boolean;
  /** Hay un medio propio para cobrar (Mercado Pago o Wompi). */
  collectorConnected: boolean;
  /** Moneda en la que cobra el medio elegido (Mercado Pago: la de su país; Wompi: "COP"). */
  collectorCurrency: string | null;
  albumCurrency: string;
  balanceUsdCents: number;
  hasFx: boolean;
  allDigital: boolean;
  unitPriceStored: number | null;
  /** Álbum dentro de un evento (puede cobrar el organizador): fuera del piloto. */
  inEvent: boolean;
  /** Fotos del pedido. Con 0 (sólo videos) no hace falta precio por foto. Sin dato, se exige. */
  photoCount?: number;
}): { ok: true } | { ok: false; block: IntlSaleBlock } {
  if (!input.pilot) return { ok: false, block: "NOT_PILOT" };
  if (input.inEvent) return { ok: false, block: "EVENT_ALBUM" };
  // Los nombres NO_MP / MP_COUNTRY_MISMATCH quedan por compatibilidad: valen para cualquier medio.
  if (!input.collectorConnected) return { ok: false, block: "NO_MP" };
  if (input.collectorCurrency !== input.albumCurrency) return { ok: false, block: "MP_COUNTRY_MISMATCH" };
  if (!input.allDigital) return { ok: false, block: "NOT_DIGITAL_ONLY" };
  if (input.photoCount !== 0 && (!input.unitPriceStored || input.unitPriceStored <= 0)) {
    return { ok: false, block: "NO_PRICE" };
  }
  if (!input.hasFx) return { ok: false, block: "NO_FX" };
  if (input.balanceUsdCents <= 0) return { ok: false, block: "NO_BALANCE" };
  return { ok: true };
}

/** Moneda en la que cobra Wompi (solo Colombia). */
export const WOMPI_CURRENCY = "COP";

/** Etiquetas fijas que ve el comprador al elegir cómo pagar. */
export const INTL_PROVIDER_LABELS = {
  WOMPI_OWN: "Nequi, PSE, Bancolombia o tarjeta",
  MERCADOPAGO_OWN: "Mercado Pago (tarjeta, saldo de Mercado Pago)",
} as const;

export type IntlPaymentOption = { provider: IntlCollectionProvider; label: string };

/** Texto cuando hay más de un medio y el comprador no eligió (o eligió uno que no está). */
export const INTL_CHOOSE_PROVIDER_MESSAGE = "Elige cómo quieres pagar";

/**
 * Medios que se le ofrecen al comprador, Wompi primero. Wompi solo cobra en COP; la moneda
 * de Mercado Pago se controla al crear el pedido (depende del país de la cuenta). PayPal no
 * cobra pedidos. Sin claves: solo el medio y su etiqueta.
 */
export function intlPaymentOptions(
  collectors: ReadonlyArray<{ provider: IntlCollectionProvider }>,
  albumCurrency: string,
): IntlPaymentOption[] {
  const has = (p: IntlCollectionProvider) => collectors.some((c) => c.provider === p);
  const options: IntlPaymentOption[] = [];
  if (has("WOMPI_OWN") && albumCurrency === WOMPI_CURRENCY) {
    options.push({ provider: "WOMPI_OWN", label: INTL_PROVIDER_LABELS.WOMPI_OWN });
  }
  if (has("MERCADOPAGO_OWN")) {
    options.push({ provider: "MERCADOPAGO_OWN", label: INTL_PROVIDER_LABELS.MERCADOPAGO_OWN });
  }
  return options;
}

/**
 * Medio del pedido: el que pidió el comprador si está entre las opciones; si no pidió nada y
 * hay una sola opción, esa. Si no, null (la ruta responde «Elige cómo quieres pagar»).
 */
export function pickIntlProvider(
  options: ReadonlyArray<{ provider: IntlCollectionProvider }>,
  requested?: string | null,
): IntlCollectionProvider | null {
  if (requested) return options.find((o) => o.provider === requested)?.provider ?? null;
  return options.length === 1 ? options[0].provider : null;
}

/** Mensaje para el cliente: no se explica el motivo interno. */
export function intlBlockMessage(_block: IntlSaleBlock): string {
  return "La venta de este álbum está pausada momentáneamente. Probá de nuevo más tarde.";
}

export function buildIntlSnapshot(p: { currency: string; subtotalStored: number; commissionStored: number }) {
  return {
    [INTL_SNAPSHOT_KEY]: {
      commissionPercent: INTL_COMMISSION_PERCENT,
      subtotalStored: p.subtotalStored,
      commissionStored: p.commissionStored,
      currency: p.currency,
    },
  };
}

/** En el piloto solo cobra el fotógrafo con su propio Mercado Pago (nunca el organizador de un evento). */
export function intlCollectorAllowed(collectorType: string): boolean {
  return collectorType === "PHOTOGRAPHER";
}
