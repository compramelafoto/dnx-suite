/**
 * Clave con la que se cobra un pedido internacional: el Access Token de la aplicación propia
 * de Mercado Pago que el fotógrafo pegó en «Cobros internacionales» (ClfIntlCollectionAccount).
 *
 * No se usa la conexión de siempre («Conectar Mercado Pago»): esa clave pertenece a la
 * aplicación argentina de DNX y Mercado Pago rechaza el pago con «La cuenta del vendedor es
 * de otro país» (prueba real del 14/11/2026, pedido 6273).
 */
import type { IntlCollectionProvider, IntlCollectionSecret, IntlPaymentsEnvironment } from "./collection-secret";

export type ActiveCollectionAccount = {
  id: string;
  provider: IntlCollectionProvider;
  environment: IntlPaymentsEnvironment;
  credentialId: string;
};

export type IntlCollectorTokenDeps = {
  getActiveAccount: (userId: number) => Promise<ActiveCollectionAccount | null>;
  decrypt: (credentialId: string) => Promise<IntlCollectionSecret>;
  environment: () => IntlPaymentsEnvironment;
};

async function defaultDeps(): Promise<IntlCollectorTokenDeps> {
  const [{ getActiveCollectionAccount }, vault, { resolveIntlPaymentsEnvironment }] = await Promise.all([
    import("./collection-account-service"),
    import("./collection-vault"),
    import("./collection-secret"),
  ]);
  return {
    getActiveAccount: getActiveCollectionAccount,
    decrypt: async (credentialId) => vault.decryptCollectionSecret(credentialId, await vault.defaultCollectionVaultDeps()),
    environment: () => resolveIntlPaymentsEnvironment(),
  };
}

/**
 * Access Token propio de Mercado Pago del fotógrafo, o null si no tiene una cuenta propia
 * activa de Mercado Pago en el entorno actual. Nunca tira: ante un error devuelve null
 * (la venta queda pausada como «sin Mercado Pago», no se cobra con otra clave).
 */
export async function resolveIntlCollectorToken(
  userId: number | null | undefined,
  deps?: IntlCollectorTokenDeps,
): Promise<string | null> {
  if (userId == null) return null;
  try {
    const d = deps ?? (await defaultDeps());
    const account = await d.getActiveAccount(userId);
    if (!account || account.provider !== "MERCADOPAGO_OWN") return null;
    if (account.environment !== d.environment()) return null;
    const secret = await d.decrypt(account.credentialId);
    if (secret.provider !== "MERCADOPAGO_OWN") return null;
    return secret.accessToken;
  } catch (err) {
    console.error("[intl] no se pudo leer la clave propia de Mercado Pago", {
      userId,
      err: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}
