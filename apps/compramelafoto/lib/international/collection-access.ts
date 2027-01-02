import { getCountry, isInternationalCountry } from "./countries";
import { countryMismatchMessage } from "./collection-check";
import type { IntlCollectionProvider } from "./collection-secret";

export type CollectionAccess =
  | { available: false }
  | {
      available: true;
      /** Medio principal del país. */
      provider: IntlCollectionProvider;
      /** Todos los medios que puede conectar (principal primero). */
      providers: IntlCollectionProvider[];
      countryCode: string;
      countryName: string;
    };

export type CollectionAccountView = {
  provider: IntlCollectionProvider;
  secretLast4: string;
  accountLabel: string | null;
  accountCountryCode: string | null;
  connectedAt: string;
  lastCheckedAt: string | null;
  warning: string | null;
};

const PROVIDER_NAMES: Record<IntlCollectionProvider, string> = {
  MERCADOPAGO_OWN: "Mercado Pago",
  PAYPAL_OWN: "PayPal",
  WOMPI_OWN: "Wompi",
};

/** Disponible solo con el interruptor encendido y un país internacional (no Argentina). */
export function resolveCollectionAccess(input: {
  enabled: boolean;
  countryCode: string | null;
  wompiEnabled?: boolean;
}): CollectionAccess {
  if (!input.enabled || !isInternationalCountry(input.countryCode)) return { available: false };
  const country = getCountry(input.countryCode);
  if (!country || country.provider === "MERCADOPAGO_AR_SPLIT") return { available: false };
  const providers: IntlCollectionProvider[] = [country.provider];
  for (const alt of country.altProviders ?? []) {
    if (alt === "WOMPI_OWN" && input.wompiEnabled) providers.push(alt);
  }
  return {
    available: true,
    provider: country.provider,
    providers,
    countryCode: country.code,
    countryName: country.name,
  };
}

export function toProvider(value: string): IntlCollectionProvider {
  if (value === "PAYPAL_OWN") return "PAYPAL_OWN";
  if (value === "WOMPI_OWN") return "WOMPI_OWN";
  return "MERCADOPAGO_OWN";
}

/** Ids de las cuentas ACTIVE del mismo medio: las que se desactivan al conectar otra de ese medio. */
export function accountsToDeactivate(
  active: ReadonlyArray<{ id: string; provider: string }>,
  provider: IntlCollectionProvider,
): string[] {
  return active.filter((a) => a.provider === provider).map((a) => a.id);
}

/** Vista que puede salir por la API: sin secretos ni id de credencial. */
export function toCollectionAccountView(
  row: {
    provider: string;
    secretLast4: string;
    accountLabel: string | null;
    accountCountryCode: string | null;
    connectedAt: Date;
    lastCheckedAt: Date | null;
  },
  access: Extract<CollectionAccess, { available: true }>,
): CollectionAccountView {
  const provider = toProvider(row.provider);
  const warning =
    !access.providers.includes(provider)
      ? `La cuenta conectada es de ${PROVIDER_NAMES[provider]} y no corresponde a ${access.countryName}. Conectá la cuenta correcta.`
      : countryMismatchMessage(access.countryCode, row.accountCountryCode);
  return {
    provider,
    secretLast4: row.secretLast4,
    accountLabel: row.accountLabel,
    accountCountryCode: row.accountCountryCode,
    connectedAt: row.connectedAt.toISOString(),
    lastCheckedAt: row.lastCheckedAt ? row.lastCheckedAt.toISOString() : null,
    warning,
  };
}

/** De las cuentas ACTIVE, la más reciente del medio pedido (o null). */
export function latestAccountOfProvider<T extends { provider: string; connectedAt: Date }>(
  rows: readonly T[],
  provider: IntlCollectionProvider,
): T | null {
  let best: T | null = null;
  for (const row of rows) {
    if (row.provider !== provider) continue;
    if (!best || row.connectedAt.getTime() > best.connectedAt.getTime()) best = row;
  }
  return best;
}

/** Los intentos de Wompi en PENDING más nuevos que esto todavía pueden confirmarse (48 h). */
export function pendingWompiCutoff(now: Date): Date {
  return new Date(now.getTime() - 48 * 60 * 60 * 1000);
}
