import { prisma } from "@/lib/prisma";
import { isInternationalEnabled, isWompiEnabled } from "./flag";
import {
  accountsToDeactivate,
  latestAccountOfProvider,
  pendingWompiCutoff,
  resolveCollectionAccess,
  toCollectionAccountView,
  toProvider,
  type CollectionAccess,
  type CollectionAccountView,
} from "./collection-access";
import {
  cleanCollectionSecret,
  collectionSecretLast4,
  resolveIntlPaymentsEnvironment,
  validateCollectionSecret,
  type IntlCollectionProvider,
  type IntlPaymentsEnvironment,
} from "./collection-secret";
import {
  decryptCollectionSecret,
  defaultCollectionVaultDeps,
  encryptCollectionSecret,
  isCollectionVaultConfigured,
} from "./collection-vault";
import { checkCollectionSecret, checkFailureMessage, type CollectionCheckResult } from "./collection-check";

export type CollectionServiceError = { status: 400 | 404 | 502 | 503; error: string };

type AvailableAccess = Extract<CollectionAccess, { available: true }>;

const NOT_AVAILABLE: CollectionServiceError = { status: 404, error: "No disponible." };
const VAULT_NOT_CONFIGURED: CollectionServiceError = {
  status: 503,
  error: "Los cobros internacionales todavía no están disponibles.",
};

async function resolveAccessForUser(userId: number): Promise<CollectionAccess> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { countryCode: true } });
  return resolveCollectionAccess({
    enabled: isInternationalEnabled(),
    countryCode: user?.countryCode ?? null,
    wompiEnabled: isWompiEnabled(),
  });
}

/** Cuenta ACTIVE del fotógrafo en ese medio (la más reciente si hubiera más de una). */
function findActiveAccount(userId: number, provider?: IntlCollectionProvider) {
  return prisma.clfIntlCollectionAccount.findFirst({
    where: { userId, status: "ACTIVE", ...(provider ? { provider } : {}) },
    orderBy: { connectedAt: "desc" },
  });
}

type ActiveRow = NonNullable<Awaited<ReturnType<typeof findActiveAccount>>>;

function findActiveAccounts(userId: number) {
  return prisma.clfIntlCollectionAccount.findMany({
    where: { userId, status: "ACTIVE" },
    orderBy: { connectedAt: "asc" },
  });
}

function checkError(
  result: Extract<CollectionCheckResult, { ok: false }>,
  provider: IntlCollectionProvider,
): CollectionServiceError {
  return {
    status: result.reason === "INVALID_CREDENTIALS" ? 400 : 502,
    error: checkFailureMessage(result.reason, provider),
  };
}

function toEnvironment(value: string): IntlPaymentsEnvironment {
  return value === "PROD" ? "PROD" : "TEST";
}

export async function getCollectionState(userId: number): Promise<{
  access: CollectionAccess;
  accounts: CollectionAccountView[];
  /** Hay intentos de Wompi PENDING de menos de 48 h en la cuenta activa (para avisar al desconectar). */
  hasPendingWompiPayments: boolean;
}> {
  const access = await resolveAccessForUser(userId);
  if (!access.available) return { access, accounts: [], hasPendingWompiPayments: false };
  const rows = await findActiveAccounts(userId);
  const wompi = rows.find((row) => row.provider === "WOMPI_OWN");
  const hasPendingWompiPayments = wompi
    ? (await prisma.clfWompiAttempt.count({
        where: { collectionAccountId: wompi.id, status: "PENDING", createdAt: { gt: pendingWompiCutoff(new Date()) } },
      })) > 0
    : false;
  return { access, accounts: rows.map((row) => toCollectionAccountView(row, access)), hasPendingWompiPayments };
}

export async function connectCollectionAccount(
  userId: number,
  raw: unknown,
): Promise<{ account: CollectionAccountView } | CollectionServiceError> {
  const access = await resolveAccessForUser(userId);
  if (!access.available) return NOT_AVAILABLE;

  const secret = cleanCollectionSecret(raw);
  if (!secret || !access.providers.includes(secret.provider)) {
    return { status: 400, error: "Completá las credenciales." };
  }

  const environment = resolveIntlPaymentsEnvironment();
  const invalid = validateCollectionSecret(secret, environment);
  if (invalid) return { status: 400, error: invalid };

  if (!isCollectionVaultConfigured(environment)) return VAULT_NOT_CONFIGURED;

  const check = await checkCollectionSecret(secret, environment);
  if (!check.ok) return checkError(check, secret.provider);

  const { credentialId } = await encryptCollectionSecret(secret, environment, await defaultCollectionVaultDeps());

  const now = new Date();
  // El índice único parcial admite una sola cuenta ACTIVE por medio: se desactiva solo la del mismo medio.
  const sameProvider = accountsToDeactivate(await findActiveAccounts(userId), secret.provider);
  const [, created] = await prisma.$transaction([
    prisma.clfIntlCollectionAccount.updateMany({
      where: { id: { in: sameProvider }, userId, status: "ACTIVE" },
      data: { status: "INACTIVE", disconnectedAt: now },
    }),
    prisma.clfIntlCollectionAccount.create({
      data: {
        userId,
        provider: secret.provider,
        environment,
        credentialId,
        secretLast4: collectionSecretLast4(secret),
        accountId: check.accountId,
        accountLabel: check.accountLabel,
        accountCountryCode: check.accountCountryCode,
        status: "ACTIVE",
        connectedAt: now,
        lastCheckedAt: now,
      },
    }),
  ]);

  // Con la cuenta propia ya puede vender: el adelanto de 25 USD queda a la vista en su saldo.
  if (secret.provider === "MERCADOPAGO_OWN" || secret.provider === "WOMPI_OWN") {
    try {
      const { ensureAdvanceGranted } = await import("./wallet-store");
      await ensureAdvanceGranted(userId);
    } catch (err) {
      console.error("[intl] no se pudo dar el adelanto al conectar", { userId, err });
    }
  }

  return { account: toCollectionAccountView(created, access) };
}

/** Desconecta sin borrar ni revocar la credencial: queda INACTIVE y cifrada. */
export async function disconnectCollectionAccount(
  userId: number,
  provider: IntlCollectionProvider,
): Promise<{ ok: true } | CollectionServiceError> {
  await prisma.clfIntlCollectionAccount.updateMany({
    where: { userId, status: "ACTIVE", provider },
    data: { status: "INACTIVE", disconnectedAt: new Date() },
  });
  return { ok: true };
}

export async function recheckCollectionAccount(
  userId: number,
  provider: IntlCollectionProvider,
): Promise<{ account: CollectionAccountView } | CollectionServiceError> {
  const access = await resolveAccessForUser(userId);
  if (!access.available) return NOT_AVAILABLE;

  const row = await findActiveAccount(userId, provider);
  if (!row) return { status: 404, error: "No hay una cuenta conectada." };

  const environment = toEnvironment(row.environment);
  if (!isCollectionVaultConfigured(environment)) return VAULT_NOT_CONFIGURED;

  const secret = await decryptCollectionSecret(row.credentialId, await defaultCollectionVaultDeps());
  const check = await checkCollectionSecret(secret, environment);
  if (!check.ok) return checkError(check, secret.provider);

  const updated = await prisma.clfIntlCollectionAccount.update({
    where: { id: row.id },
    data: {
      lastCheckedAt: new Date(),
      accountLabel: check.accountLabel,
      accountCountryCode: check.accountCountryCode,
    },
  });
  return { account: toCollectionAccountView(updated, access) };
}

/** Para el cobro: cuentas ACTIVAS (una por medio) con el id de credencial. Nunca sale por una ruta. */
export async function getActiveCollectionAccounts(userId: number): Promise<
  Array<{
    id: string;
    provider: IntlCollectionProvider;
    environment: IntlPaymentsEnvironment;
    credentialId: string;
  }>
> {
  const rows = await findActiveAccounts(userId);
  return rows.map((row) => ({
    id: row.id,
    provider: toProvider(row.provider),
    environment: toEnvironment(row.environment),
    credentialId: row.credentialId,
  }));
}

/**
 * Para confirmar pagos ya iniciados: la cuenta por id, **aunque esté INACTIVE** (se cobró con
 * ella antes de que el fotógrafo la desconectara). Nunca sale por una ruta.
 */
export async function getCollectionAccountById(accountId: string): Promise<{
  id: string;
  provider: IntlCollectionProvider;
  environment: IntlPaymentsEnvironment;
  credentialId: string;
  status: string;
} | null> {
  const row = await prisma.clfIntlCollectionAccount.findUnique({ where: { id: accountId } });
  if (!row) return null;
  return {
    id: row.id,
    provider: toProvider(row.provider),
    environment: toEnvironment(row.environment),
    credentialId: row.credentialId,
    status: row.status,
  };
}

/**
 * Envoltorio para quien todavía espera la cuenta propia de Mercado Pago (el cobro con
 * Mercado Pago propio): devuelve la ACTIVA de Mercado Pago, nunca la de otro medio.
 */
export async function getActiveCollectionAccount(userId: number): Promise<{
  id: string;
  provider: IntlCollectionProvider;
  environment: IntlPaymentsEnvironment;
  credentialId: string;
} | null> {
  const row = latestAccountOfProvider<ActiveRow>(await findActiveAccounts(userId), "MERCADOPAGO_OWN");
  if (!row) return null;
  return {
    id: row.id,
    provider: "MERCADOPAGO_OWN",
    environment: toEnvironment(row.environment),
    credentialId: row.credentialId,
  };
}

/**
 * Medio sobre el que actúa «desconectar» o «probar»: el pedido (si viene y es válido) o, si no
 * viene, la única cuenta activa (así siguen andando los clientes viejos). null si es ambiguo.
 */
export async function resolveProviderForAction(
  userId: number,
  requested: string | null | undefined,
): Promise<IntlCollectionProvider | null> {
  if (requested === "MERCADOPAGO_OWN" || requested === "PAYPAL_OWN" || requested === "WOMPI_OWN") return requested;
  if (requested) return null;
  const accounts = await findActiveAccounts(userId);
  return accounts.length === 1 ? toProvider(accounts[0].provider) : null;
}
