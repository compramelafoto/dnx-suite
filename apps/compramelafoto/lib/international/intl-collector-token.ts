/**
 * Con qué se cobra un pedido internacional: las cuentas propias del fotógrafo cargadas en
 * «Cobros internacionales» (ClfIntlCollectionAccount): su aplicación de Mercado Pago y,
 * en Colombia, su comercio de Wompi.
 *
 * No se usa la conexión de siempre («Conectar Mercado Pago»): esa clave pertenece a la
 * aplicación argentina de DNX y Mercado Pago rechaza el pago con «La cuenta del vendedor es
 * de otro país» (prueba real del 14/11/2026, pedido 6273).
 */
import { isWompiEnabled } from "./flag";
import type { IntlCollectionProvider, IntlCollectionSecret, IntlPaymentsEnvironment } from "./collection-secret";

export type ActiveCollectionAccount = {
  id: string;
  provider: IntlCollectionProvider;
  environment: IntlPaymentsEnvironment;
  credentialId: string;
};

/** Medio con el que se cobra un pedido. Las claves solo viven en el servidor: nunca salen por una ruta. */
export type IntlCollector =
  | { provider: "MERCADOPAGO_OWN"; accountId: string; accessToken: string }
  | {
      provider: "WOMPI_OWN";
      accountId: string;
      environment: IntlPaymentsEnvironment;
      secret: Extract<IntlCollectionSecret, { provider: "WOMPI_OWN" }>;
    };

export type IntlCollectorTokenDeps = {
  /** Cuentas ACTIVAS del fotógrafo (una por medio). */
  getActiveAccounts?: (userId: number) => Promise<ActiveCollectionAccount[]>;
  /** Forma vieja (solo la cuenta de Mercado Pago); se usa si no viene `getActiveAccounts`. */
  getActiveAccount?: (userId: number) => Promise<ActiveCollectionAccount | null>;
  decrypt: (credentialId: string) => Promise<IntlCollectionSecret>;
  environment: () => IntlPaymentsEnvironment;
  /** Interruptor de Wompi; por defecto, `isWompiEnabled()`. */
  wompiEnabled?: () => boolean;
};

/** Orden en que se ofrecen los medios: Wompi primero (en Colombia es el que más se usa). */
const COLLECTOR_ORDER: IntlCollectionProvider[] = ["WOMPI_OWN", "MERCADOPAGO_OWN"];

async function defaultDeps(): Promise<IntlCollectorTokenDeps> {
  const [{ getActiveCollectionAccounts }, vault, { resolveIntlPaymentsEnvironment }] = await Promise.all([
    import("./collection-account-service"),
    import("./collection-vault"),
    import("./collection-secret"),
  ]);
  return {
    getActiveAccounts: getActiveCollectionAccounts,
    decrypt: async (credentialId) => vault.decryptCollectionSecret(credentialId, await vault.defaultCollectionVaultDeps()),
    environment: () => resolveIntlPaymentsEnvironment(),
    wompiEnabled: () => isWompiEnabled(),
  };
}

/**
 * Medios que pueden cobrar, sin descifrar nada: del entorno actual, Mercado Pago siempre y
 * Wompi solo con el interruptor encendido. Ordenados con Wompi primero.
 */
export function activeIntlProviders(
  accounts: Array<Pick<ActiveCollectionAccount, "provider" | "environment">>,
  environment: IntlPaymentsEnvironment,
  wompiEnabled: boolean,
): IntlCollectionProvider[] {
  return COLLECTOR_ORDER.filter((provider) => {
    if (provider === "WOMPI_OWN" && !wompiEnabled) return false;
    return accounts.some((a) => a.provider === provider && a.environment === environment);
  });
}

async function readActiveAccounts(d: IntlCollectorTokenDeps, userId: number): Promise<ActiveCollectionAccount[]> {
  if (d.getActiveAccounts) return d.getActiveAccounts(userId);
  const one = d.getActiveAccount ? await d.getActiveAccount(userId) : null;
  return one ? [one] : [];
}

function toCollector(account: ActiveCollectionAccount, secret: IntlCollectionSecret): IntlCollector | null {
  if (account.provider === "MERCADOPAGO_OWN" && secret.provider === "MERCADOPAGO_OWN") {
    return { provider: "MERCADOPAGO_OWN", accountId: account.id, accessToken: secret.accessToken };
  }
  if (account.provider === "WOMPI_OWN" && secret.provider === "WOMPI_OWN") {
    return { provider: "WOMPI_OWN", accountId: account.id, environment: account.environment, secret };
  }
  return null;
}

async function collect(
  userId: number | null | undefined,
  deps: IntlCollectorTokenDeps | undefined,
  only?: IntlCollectionProvider,
): Promise<IntlCollector[]> {
  if (userId == null) return [];
  let d: IntlCollectorTokenDeps;
  let accounts: ActiveCollectionAccount[];
  try {
    d = deps ?? (await defaultDeps());
    accounts = await readActiveAccounts(d, userId);
  } catch (err) {
    console.error("[intl] no se pudieron leer las cuentas de cobro", {
      userId,
      err: err instanceof Error ? err.message : String(err),
    });
    return [];
  }
  const environment = d.environment();
  const providers = activeIntlProviders(accounts, environment, (d.wompiEnabled ?? isWompiEnabled)()).filter(
    (p) => !only || p === only,
  );
  const collectors: IntlCollector[] = [];
  for (const provider of providers) {
    const account = accounts.find((a) => a.provider === provider && a.environment === environment);
    if (!account) continue;
    try {
      const collector = toCollector(account, await d.decrypt(account.credentialId));
      if (collector) collectors.push(collector);
    } catch (err) {
      // Solo el mensaje: nunca la clave.
      console.error("[intl] no se pudo leer la clave propia de cobro", {
        userId,
        provider,
        err: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return collectors;
}

/**
 * Cobradores del fotógrafo en el entorno actual, Wompi primero (solo con el interruptor
 * encendido). Nunca tira: si una cuenta falla se omite; si falla todo, lista vacía
 * (la venta queda pausada, no se cobra con otra clave).
 */
export async function resolveIntlCollectors(
  userId: number | null | undefined,
  deps?: IntlCollectorTokenDeps,
): Promise<IntlCollector[]> {
  return collect(userId, deps);
}

/**
 * Access Token propio de Mercado Pago del fotógrafo, o null si no tiene una cuenta propia
 * activa de Mercado Pago en el entorno actual. Nunca tira. No descifra la cuenta de Wompi.
 */
export async function resolveIntlCollectorToken(
  userId: number | null | undefined,
  deps?: IntlCollectorTokenDeps,
): Promise<string | null> {
  const [mp] = await collect(userId, deps, "MERCADOPAGO_OWN");
  return mp?.provider === "MERCADOPAGO_OWN" ? mp.accessToken : null;
}

/**
 * Medios que se le ofrecen al comprador, sin descifrar claves (para la página pública).
 * Misma regla que `resolveIntlCollectors`. Nunca tira.
 */
export async function activeIntlProvidersForPhotographer(
  userId: number | null | undefined,
  deps?: Pick<IntlCollectorTokenDeps, "getActiveAccounts" | "environment" | "wompiEnabled">,
): Promise<IntlCollectionProvider[]> {
  if (userId == null) return [];
  try {
    const d = deps ?? (await defaultDeps());
    const accounts = d.getActiveAccounts ? await d.getActiveAccounts(userId) : [];
    return activeIntlProviders(accounts, d.environment(), (d.wompiEnabled ?? isWompiEnabled)());
  } catch (err) {
    console.error("[intl] no se pudieron leer los medios de cobro", {
      userId,
      err: err instanceof Error ? err.message : String(err),
    });
    return [];
  }
}

export type WompiCollectorByIdDeps = {
  getAccountById: (accountId: string) => Promise<(ActiveCollectionAccount & { status: string }) | null>;
  decrypt: (credentialId: string) => Promise<IntlCollectionSecret>;
  environment: () => IntlPaymentsEnvironment;
};

async function defaultWompiByIdDeps(): Promise<WompiCollectorByIdDeps> {
  const [{ getCollectionAccountById }, vault, { resolveIntlPaymentsEnvironment }] = await Promise.all([
    import("./collection-account-service"),
    import("./collection-vault"),
    import("./collection-secret"),
  ]);
  return {
    getAccountById: getCollectionAccountById,
    decrypt: async (credentialId) => vault.decryptCollectionSecret(credentialId, await vault.defaultCollectionVaultDeps()),
    environment: () => resolveIntlPaymentsEnvironment(),
  };
}

/**
 * Cuenta de Wompi con la que se abrió un intento de pago, leída por id **aunque ya esté
 * INACTIVE** y sin mirar el interruptor: un pedido ya creado se sigue confirmando con la
 * cuenta con la que se cobró. Respeta el entorno (una cuenta de prueba no confirma en
 * producción). Nunca tira: ante un error devuelve null.
 */
export async function resolveWompiCollectorByAccountId(
  accountId: string,
  deps?: WompiCollectorByIdDeps,
): Promise<Extract<IntlCollector, { provider: "WOMPI_OWN" }> | null> {
  try {
    const d = deps ?? (await defaultWompiByIdDeps());
    const account = await d.getAccountById(accountId);
    if (!account || account.provider !== "WOMPI_OWN") return null;
    if (account.environment !== d.environment()) return null;
    const collector = toCollector(account, await d.decrypt(account.credentialId));
    return collector?.provider === "WOMPI_OWN" ? collector : null;
  } catch (err) {
    console.error("[intl] no se pudo leer la cuenta de Wompi del intento", {
      accountId,
      err: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}
