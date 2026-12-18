/**
 * Cliente mínimo de Wompi Colombia. Cada fotógrafo usa SUS claves; acá no se guarda ni se loguea ninguna.
 *
 * Verificado contra la documentación el 2026-12-17:
 * - Firma de integridad (https://docs.wompi.co/docs/colombia/widget-checkout-web/): SHA-256 en hex de
 *   `<referencia><monto en centavos><moneda><secreto de integridad>`. Con `expiration-time` (opcional, no
 *   lo usamos) se inserta la fecha de expiración antes del secreto.
 * - Web Checkout: GET https://checkout.wompi.co/p/ con `public-key`, `currency`, `amount-in-cents`,
 *   `reference`, `signature:integrity` (obligatorios) y `redirect-url` (opcional).
 * - Bases y prefijos (https://docs.wompi.co/docs/colombia/ambientes-y-llaves/): producción
 *   https://production.wompi.co/v1, pruebas https://sandbox.wompi.co/v1; claves pub_prod_/prv_prod_ y
 *   pub_test_/prv_test_; secreto de integridad prod_integrity_ / test_integrity_.
 * - GET /transactions/{id} (https://docs.wompi.co/en/docs/colombia/transacciones/): la doc actual dice que
 *   va con la clave PRIVADA como Bearer y que sin auth o con la pública responde 404. Respuesta:
 *   { data: { id, reference, status, amount_in_cents, currency, ... } }; estados PENDING, APPROVED,
 *   DECLINED, VOIDED, ERROR. (Sondeo real en sandbox: sin auth también da 404 para un id inexistente.)
 * - GET /transactions?reference=: la doc no lo describe, pero sondeado el 2026-12-17 en sandbox existe:
 *   sin clave -> 401 INVALID_ACCESS_TOKEN "Se esperaba una llave pública o privada"; con clave mal
 *   hecha -> 401 "Llave no válida". Se asume { data: [ ...transacciones ] } con clave privada válida.
 *   Por eso sirve para probar la clave privada sin efectos (referencia al azar): 200 OK, 401 INVALID.
 * - GET /merchants/{publicKey}: sondeado: clave mal formada -> 422, bien formada inexistente -> 404.
 *   Se asume { data: { name, ... } } (la doc pública no detalla la forma).
 * - Monto mínimo: la doc no lo declara (sólo entero positivo en centavos). Sin verificar.
 */
import { createHash } from "node:crypto";
import type { IntlPaymentsEnvironment } from "./collection-secret";

const TIMEOUT_MS = 10_000;
const CHECKOUT_URL = "https://checkout.wompi.co/p/";

export type WompiStatus = "PENDING" | "APPROVED" | "DECLINED" | "VOIDED" | "ERROR";

export type WompiTransaction = {
  id: string;
  reference: string;
  status: WompiStatus;
  amountInCents: number;
  currency: string;
};

export function wompiApiBase(env: IntlPaymentsEnvironment): string {
  return env === "PROD" ? "https://production.wompi.co/v1" : "https://sandbox.wompi.co/v1";
}

export function wompiIntegritySignature(p: {
  reference: string;
  amountInCents: number;
  currency: "COP";
  integritySecret: string;
}): string {
  return createHash("sha256")
    .update(`${p.reference}${p.amountInCents}${p.currency}${p.integritySecret}`)
    .digest("hex");
}

export function buildWompiCheckoutUrl(p: {
  publicKey: string;
  reference: string;
  amountInCents: number;
  signature: string;
  redirectUrl: string;
}): string {
  const q = new URLSearchParams({
    "public-key": p.publicKey,
    currency: "COP",
    "amount-in-cents": String(p.amountInCents),
    reference: p.reference,
    "signature:integrity": p.signature,
    "redirect-url": p.redirectUrl,
  });
  return `${CHECKOUT_URL}?${q.toString()}`;
}

const STATUSES: readonly string[] = ["PENDING", "APPROVED", "DECLINED", "VOIDED", "ERROR"];

function mapTransaction(raw: unknown): WompiTransaction | null {
  if (typeof raw !== "object" || raw === null) return null;
  const t = raw as Record<string, unknown>;
  if (t.id === undefined || t.id === null) return null;
  const status = typeof t.status === "string" && STATUSES.includes(t.status) ? (t.status as WompiStatus) : "PENDING";
  return {
    id: String(t.id),
    reference: typeof t.reference === "string" ? t.reference : "",
    status,
    amountInCents: Number(t.amount_in_cents) || 0,
    currency: typeof t.currency === "string" ? t.currency : "",
  };
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  try {
    const data = await res.json();
    return typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function get(url: string, key: string, fetchImpl: typeof fetch): Promise<Response> {
  return fetchImpl(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

/**
 * Consulta una transacción. Devuelve null si no existe (404). Lanza ante red caída o error del proveedor.
 * La doc actual pide la clave privada: pasala en `privateKey`; sin ella se usa la pública (puede dar 404).
 */
export async function getWompiTransaction(
  id: string,
  p: { env: IntlPaymentsEnvironment; publicKey: string; privateKey?: string },
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<WompiTransaction | null> {
  const res = await get(
    `${wompiApiBase(p.env)}/transactions/${encodeURIComponent(id)}`,
    p.privateKey ?? p.publicKey,
    fetchImpl,
  );
  if (res.status === 404) return null;
  if (res.status !== 200) throw new Error(`Wompi respondió ${res.status}`);
  const body = await readJson(res);
  return mapTransaction(body.data);
}

/** Transacciones de una referencia (clave privada). Lanza ante error. */
export async function findWompiTransactionsByReference(
  reference: string,
  p: { env: IntlPaymentsEnvironment; privateKey: string },
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<WompiTransaction[]> {
  const res = await get(
    `${wompiApiBase(p.env)}/transactions?reference=${encodeURIComponent(reference)}`,
    p.privateKey,
    fetchImpl,
  );
  if (res.status === 404) return [];
  if (res.status !== 200) throw new Error(`Wompi respondió ${res.status}`);
  const body = await readJson(res);
  const list = Array.isArray(body.data) ? body.data : [];
  return list.map(mapTransaction).filter((t): t is WompiTransaction => t !== null);
}

/** Comprueba la clave pública y devuelve el nombre del comercio. Nunca lanza. */
export async function getWompiMerchant(
  publicKey: string,
  env: IntlPaymentsEnvironment,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<{ ok: true; name: string } | { ok: false; reason: "INVALID_CREDENTIALS" | "PROVIDER_UNAVAILABLE" }> {
  try {
    const res = await get(`${wompiApiBase(env)}/merchants/${encodeURIComponent(publicKey)}`, publicKey, fetchImpl);
    if (res.status === 401 || res.status === 403 || res.status === 404 || res.status === 422) {
      return { ok: false, reason: "INVALID_CREDENTIALS" };
    }
    if (res.status !== 200) return { ok: false, reason: "PROVIDER_UNAVAILABLE" };
    const body = await readJson(res);
    const data = (typeof body.data === "object" && body.data !== null ? body.data : {}) as Record<string, unknown>;
    const name = typeof data.name === "string" && data.name.trim() !== "" ? data.name.trim() : "Cuenta de Wompi";
    return { ok: true, name };
  } catch {
    return { ok: false, reason: "PROVIDER_UNAVAILABLE" };
  }
}

/** Prueba la clave privada con una búsqueda de una referencia al azar (sin efectos). Nunca lanza. */
export async function checkWompiPrivateKey(
  privateKey: string,
  env: IntlPaymentsEnvironment,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<"OK" | "INVALID" | "UNAVAILABLE"> {
  try {
    const probe = `clf-check-${Math.random().toString(36).slice(2)}`;
    const res = await get(`${wompiApiBase(env)}/transactions?reference=${probe}`, privateKey, fetchImpl);
    if (res.status === 200) return "OK";
    if (res.status === 401 || res.status === 403) return "INVALID";
    return "UNAVAILABLE";
  } catch {
    return "UNAVAILABLE";
  }
}
