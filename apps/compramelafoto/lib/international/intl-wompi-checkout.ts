/**
 * Ir a pagar con Wompi (Colombia): cada vez que el comprador va a pagar se abre un intento
 * nuevo (ClfWompiAttempt) con referencia `clf-{orderId}-{n}` y se lo manda al Web Checkout.
 *
 * Freno de 30 minutos: un pago por PSE puede tardar minutos en confirmarse. Mientras haya un
 * intento PENDING de menos de 30 minutos no se abre otro pago (ni de Wompi ni de Mercado Pago),
 * para no cobrar dos veces.
 *
 * Las claves de Wompi nunca se loguean ni salen en una respuesta: solo la clave pública y la
 * firma de integridad viajan en la URL del checkout (así lo pide Wompi).
 */
import type { IntlCollectionProvider } from "./collection-secret";
import type { IntlCollector } from "./intl-collector-token";
import { buildWompiCheckoutUrl, wompiIntegritySignature } from "./wompi";
import { WOMPI_CURRENCY } from "./intl-order";

export const WOMPI_RETRY_BLOCK_MS = 30 * 60 * 1000;

/** Texto fijo (lo ve el comprador cuando quiere volver a pagar antes de tiempo). */
export const WOMPI_RETRY_BLOCKED_MESSAGE =
  "Tu pago anterior todavía se está confirmando con el banco. Esperá unos minutos y revisá tu correo antes de volver a pagar.";

const WOMPI_SALE_PAUSED_MESSAGE = "La venta de este álbum está pausada momentáneamente. Prueba de nuevo más tarde.";
const ALREADY_PAID_MESSAGE = "Este pedido ya fue pagado.";

export type WompiAttemptLike = { attemptNumber: number; status: string; createdAt: Date };

type WompiCollector = Extract<IntlCollector, { provider: "WOMPI_OWN" }>;

/** Hay un intento de Wompi que todavía se puede estar confirmando: no se abre otro pago. */
export function wompiBlocksAnyPayment(attempts: ReadonlyArray<WompiAttemptLike>, now: Date): boolean {
  return attempts.some(
    (a) => a.status === "PENDING" && now.getTime() - a.createdAt.getTime() < WOMPI_RETRY_BLOCK_MS,
  );
}

export function decideWompiCheckout(p: {
  attempts: ReadonlyArray<WompiAttemptLike>;
  now: Date;
}): { action: "NEW"; attemptNumber: number } | { action: "BLOCKED" } | { action: "ALREADY_PAID" } {
  if (p.attempts.some((a) => a.status === "APPROVED")) return { action: "ALREADY_PAID" };
  if (wompiBlocksAnyPayment(p.attempts, p.now)) return { action: "BLOCKED" };
  const last = p.attempts.reduce((max, a) => Math.max(max, a.attemptNumber), 0);
  return { action: "NEW", attemptNumber: last + 1 };
}

export function wompiReference(orderId: number, attemptNumber: number): string {
  return `clf-${orderId}-${attemptNumber}`;
}

export type IntlWompiOrder = {
  id: number;
  albumId: number;
  totalCents: number;
  currency: string;
  pricingSnapshot: unknown;
  status: string;
};

export type IntlWompiCheckoutResult =
  | { ok: true; initPoint: string }
  | { ok: false; error: string; code: "WOMPI_RETRY_BLOCKED" | "INTL_SALE_PAUSED" | "ALREADY_PAID"; httpStatus: 409 };

export type IntlWompiCheckoutDeps = {
  listAttempts: (orderId: number) => Promise<WompiAttemptLike[]>;
  /** Cuenta Wompi ACTIVA del fotógrafo del álbum, o null (venta pausada). */
  resolveCollector: (order: IntlWompiOrder) => Promise<WompiCollector | null>;
  /** Tira un error con `code: "P2002"` si la referencia ya existe (dos clics a la vez). */
  createAttempt: (data: {
    orderId: number;
    attemptNumber: number;
    reference: string;
    amountInCents: number;
    collectionAccountId: string;
  }) => Promise<void>;
  markOrderPending: (orderId: number) => Promise<void>;
  baseUrl: () => string;
  now: () => Date;
};

function blocked(): IntlWompiCheckoutResult {
  return { ok: false, code: "WOMPI_RETRY_BLOCKED", error: WOMPI_RETRY_BLOCKED_MESSAGE, httpStatus: 409 };
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === "P2002";
}

/** Base pública del sitio: la misma que usan las URLs de vuelta de Mercado Pago. */
export function publicAppBaseUrl(): string {
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
}

async function defaultDeps(): Promise<IntlWompiCheckoutDeps> {
  const [{ prisma }, { resolveIntlCollectors }] = await Promise.all([
    import("@/lib/prisma"),
    import("./intl-collector-token"),
  ]);
  return {
    listAttempts: (orderId) =>
      prisma.clfWompiAttempt.findMany({
        where: { orderId },
        select: { attemptNumber: true, status: true, createdAt: true },
      }),
    resolveCollector: async (order) => {
      const album = await prisma.album.findUnique({
        where: { id: order.albumId },
        select: { userId: true, eventId: true },
      });
      // Igual que con Mercado Pago: un álbum dentro de un evento queda fuera del piloto.
      if (!album || album.eventId != null) return null;
      const collectors = await resolveIntlCollectors(album.userId);
      const wompi = collectors.find((c) => c.provider === "WOMPI_OWN");
      return wompi?.provider === "WOMPI_OWN" ? wompi : null;
    },
    createAttempt: async (data) => {
      await prisma.clfWompiAttempt.create({ data: { ...data, status: "PENDING" } });
    },
    markOrderPending: async (orderId) => {
      await prisma.order.updateMany({
        where: { id: orderId, status: { not: "PAID" } },
        data: { status: "PENDING" },
      });
    },
    baseUrl: publicAppBaseUrl,
    now: () => new Date(),
  };
}

/**
 * Abre un intento de pago de Wompi para el pedido y devuelve la URL del Web Checkout.
 * Monto: `order.totalCents` (los pesos colombianos ya se guardan en centavos). La cuenta de
 * cobro queda en el intento: con ella se confirma después aunque el fotógrafo la desconecte.
 */
export async function ensureIntlWompiCheckout(
  order: IntlWompiOrder,
  deps?: IntlWompiCheckoutDeps,
): Promise<IntlWompiCheckoutResult> {
  if (order.status === "PAID") {
    return { ok: false, code: "ALREADY_PAID", error: ALREADY_PAID_MESSAGE, httpStatus: 409 };
  }
  const paused: IntlWompiCheckoutResult = {
    ok: false,
    code: "INTL_SALE_PAUSED",
    error: WOMPI_SALE_PAUSED_MESSAGE,
    httpStatus: 409,
  };
  if (order.currency !== WOMPI_CURRENCY || !(order.totalCents > 0)) return paused;

  const d = deps ?? (await defaultDeps());
  const decision = decideWompiCheckout({ attempts: await d.listAttempts(order.id), now: d.now() });
  if (decision.action === "ALREADY_PAID") {
    return { ok: false, code: "ALREADY_PAID", error: ALREADY_PAID_MESSAGE, httpStatus: 409 };
  }
  if (decision.action === "BLOCKED") return blocked();

  const collector = await d.resolveCollector(order);
  if (!collector) {
    console.info("[intl-wompi] venta pausada: sin cuenta de Wompi activa", { orderId: order.id });
    return paused;
  }

  const reference = wompiReference(order.id, decision.attemptNumber);
  const amountInCents = order.totalCents;
  try {
    await d.createAttempt({
      orderId: order.id,
      attemptNumber: decision.attemptNumber,
      reference,
      amountInCents,
      collectionAccountId: collector.accountId,
    });
  } catch (err) {
    // Otro clic creó el mismo intento un instante antes: ese pago ya está en curso.
    if (isUniqueViolation(err)) return blocked();
    throw err;
  }
  await d.markOrderPending(order.id);

  const signature = wompiIntegritySignature({
    reference,
    amountInCents,
    currency: WOMPI_CURRENCY,
    integritySecret: collector.secret.integritySecret,
  });
  const initPoint = buildWompiCheckoutUrl({
    publicKey: collector.secret.publicKey,
    reference,
    amountInCents,
    signature,
    redirectUrl: `${d.baseUrl()}/pago/wompi/retorno?orderId=${order.id}`,
  });
  return { ok: true, initPoint };
}

/**
 * Pedido de Mercado Pago con un intento de Wompi en curso: mismo freno que para Wompi.
 * Si no se pueden leer los intentos (p. ej. la tabla todavía no existe), no frena: el pago con
 * Mercado Pago no se puede romper por esto.
 */
export async function wompiAttemptBlocksOrder(
  orderId: number,
  deps?: Pick<IntlWompiCheckoutDeps, "listAttempts" | "now">,
): Promise<boolean> {
  try {
    const d = deps ?? (await defaultDeps());
    return wompiBlocksAnyPayment(await d.listAttempts(orderId), d.now());
  } catch (err) {
    console.error("[intl-wompi] no se pudieron leer los intentos de Wompi del pedido; no se frena", {
      orderId,
      err: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}

/** Plazo en el que un intento PENDING todavía puede confirmarse (el mismo del cron). */
const WAITING_FOR_BANK_MS = 48 * 60 * 60 * 1000;

/**
 * De estos pedidos, los que tienen un pago de Wompi esperando al banco (intento PENDING de menos
 * de 48 h): no se les manda «completá tu pago». Si la consulta falla, no excluye a ninguno
 * (comportamiento de antes).
 */
export async function wompiOrdersWaitingForBank(
  orderIds: number[],
  now: Date,
  deps?: { findPendingOrderIds: (orderIds: number[], since: Date) => Promise<number[]> },
): Promise<Set<number>> {
  if (orderIds.length === 0) return new Set();
  try {
    const d = deps ?? {
      findPendingOrderIds: async (ids: number[], since: Date) => {
        const { prisma } = await import("@/lib/prisma");
        const rows = await prisma.clfWompiAttempt.findMany({
          where: { orderId: { in: ids }, status: "PENDING", createdAt: { gte: since } },
          select: { orderId: true },
          distinct: ["orderId"],
        });
        return rows.map((r: { orderId: number }) => r.orderId);
      },
    };
    return new Set(await d.findPendingOrderIds(orderIds, new Date(now.getTime() - WAITING_FOR_BANK_MS)));
  } catch (err) {
    console.error("[intl-wompi] no se pudieron leer los pagos de Wompi en curso", {
      err: err instanceof Error ? err.message : String(err),
    });
    return new Set();
  }
}

export type SwitchProviderCode = "WOMPI_RETRY_BLOCKED" | "NOT_AVAILABLE" | "ALREADY_PAID";

export function decideProviderSwitch(p: {
  orderStatus: string;
  attempts: ReadonlyArray<WompiAttemptLike>;
  options: ReadonlyArray<{ provider: IntlCollectionProvider }>;
  provider: string;
  now: Date;
}): { ok: true; source: "WOMPI" | "MERCADO_PAGO" } | { ok: false; code: SwitchProviderCode } {
  if (p.orderStatus === "PAID" || p.attempts.some((a) => a.status === "APPROVED")) {
    return { ok: false, code: "ALREADY_PAID" };
  }
  if (wompiBlocksAnyPayment(p.attempts, p.now)) return { ok: false, code: "WOMPI_RETRY_BLOCKED" };
  const option = p.options.find((o) => o.provider === p.provider);
  if (!option) return { ok: false, code: "NOT_AVAILABLE" };
  if (option.provider === "WOMPI_OWN") return { ok: true, source: "WOMPI" };
  if (option.provider === "MERCADOPAGO_OWN") return { ok: true, source: "MERCADO_PAGO" };
  return { ok: false, code: "NOT_AVAILABLE" };
}

const SOURCE_FOR_PROVIDER = { WOMPI_OWN: "WOMPI", MERCADOPAGO_OWN: "MERCADO_PAGO" } as const;

/**
 * Reintento SIN elegir medio: si el medio del pedido ya no está entre las opciones del fotógrafo
 * (desconectó Wompi o se apagó) y queda UNA sola opción, se pasa a esa. Respeta el freno de 30
 * minutos y el pedido pagado (en esos casos no cambia nada y sigue el camino de siempre).
 */
export function decideAutoProviderSwitch(p: {
  orderStatus: string;
  currentSource: string;
  attempts: ReadonlyArray<WompiAttemptLike>;
  options: ReadonlyArray<{ provider: IntlCollectionProvider }>;
  now: Date;
}): { action: "KEEP" } | { action: "SWITCH"; provider: "WOMPI_OWN" | "MERCADOPAGO_OWN"; source: "WOMPI" | "MERCADO_PAGO" } {
  const current = p.currentSource === "WOMPI" ? "WOMPI_OWN" : "MERCADOPAGO_OWN";
  if (p.options.some((o) => o.provider === current)) return { action: "KEEP" };
  if (p.options.length !== 1) return { action: "KEEP" };
  const only = p.options[0].provider;
  if (only !== "WOMPI_OWN" && only !== "MERCADOPAGO_OWN") return { action: "KEEP" };
  const decision = decideProviderSwitch({ ...p, provider: only });
  if (!decision.ok) return { action: "KEEP" };
  return { action: "SWITCH", provider: only, source: SOURCE_FOR_PROVIDER[only] };
}

/** Aplica `decideAutoProviderSwitch` al pedido. Nunca tira: ante un error deja el pedido como está. */
export async function autoSwitchIntlPaymentProviderIfUnavailable(orderId: number): Promise<void> {
  try {
    const [{ prisma }, { intlPaymentOptionsForPhotographer }] = await Promise.all([
      import("@/lib/prisma"),
      import("./intl-order-service"),
    ]);
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: { status: true, currency: true, checkoutPaymentSource: true, album: { select: { userId: true } } },
    });
    if (!order?.album) return;
    const d = await defaultDeps();
    const decision = decideAutoProviderSwitch({
      orderStatus: order.status,
      currentSource: String(order.checkoutPaymentSource),
      attempts: await d.listAttempts(orderId),
      options: await intlPaymentOptionsForPhotographer(order.album.userId, order.currency),
      now: d.now(),
    });
    if (decision.action !== "SWITCH") return;
    await prisma.order.updateMany({
      where: { id: orderId, status: { not: "PAID" } },
      data: { checkoutPaymentSource: decision.source },
    });
    console.info("[intl-wompi] el medio del pedido ya no está disponible; se pasa al único que queda", {
      orderId,
      source: decision.source,
    });
  } catch (err) {
    console.error("[intl-wompi] no se pudo revisar el medio de pago del pedido", {
      orderId,
      err: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * Reintentar con otro medio: cambia `checkoutPaymentSource` del pedido si el medio está entre
 * los que el fotógrafo tiene activos y no hay un pago de Wompi confirmándose.
 */
export async function switchIntlPaymentProvider(
  orderId: number,
  provider: IntlCollectionProvider,
): Promise<{ ok: true } | { ok: false; code: SwitchProviderCode }> {
  const [{ prisma }, { intlPaymentOptionsForPhotographer }] = await Promise.all([
    import("@/lib/prisma"),
    import("./intl-order-service"),
  ]);
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { status: true, currency: true, album: { select: { userId: true } } },
  });
  if (!order?.album) return { ok: false, code: "NOT_AVAILABLE" };
  const d = await defaultDeps();
  const decision = decideProviderSwitch({
    orderStatus: order.status,
    attempts: await d.listAttempts(orderId),
    options: await intlPaymentOptionsForPhotographer(order.album.userId, order.currency),
    provider,
    now: d.now(),
  });
  if (!decision.ok) return decision;
  const updated = await prisma.order.updateMany({
    where: { id: orderId, status: { not: "PAID" } },
    data: { checkoutPaymentSource: decision.source },
  });
  return updated.count === 1 ? { ok: true } : { ok: false, code: "ALREADY_PAID" };
}
