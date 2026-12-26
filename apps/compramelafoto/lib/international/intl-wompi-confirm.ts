/**
 * Confirmar un pago de Wompi (Colombia) una sola vez y entregar las fotos.
 *
 * Lo pueden llamar a la vez la página de vuelta, la consulta que hace esa página cada 5 s y el
 * cron. La única puerta para los efectos (entrega, correos, comisión, referidos) es el
 * `updateMany` del pedido con `status != PAID`: el que lo cambia entrega; el resto no.
 * Si el pedido ya estaba pagado con OTRA transacción (otro intento de Wompi o Mercado Pago),
 * el intento queda DUPLICATE y se avisa al fotógrafo y al admin para que devuelvan el pago de más.
 *
 * Bajo una misma referencia (intento) puede haber VARIAS transacciones: el comprador paga con
 * tarjeta, se la rechazan y dentro del mismo widget paga por PSE. Por eso se decide por
 * REFERENCIA y no por transacción: alguna aprobada → se confirma; si no, alguna pendiente → el
 * intento sigue PENDING; sólo si TODAS fallaron el intento pasa a fallido. Un intento fallido de
 * menos de 48 h se sigue revisando (el cron lo vuelve a consultar).
 *
 * Nunca se loguean ni devuelven claves de Wompi.
 */
import type { IntlPaymentsEnvironment } from "./collection-secret";
import { formatMoney, majorToStored } from "./money";
import type { WompiTransaction } from "./wompi";

export type WompiJudgement = "APPROVED" | "PENDING" | "FAILED" | "MISMATCH";

/** ¿Esta transacción paga este intento? Referencia, moneda y monto exactos (en centavos). */
export function judgeWompiTransaction(
  order: { totalCents: number; currency: string },
  attempt: { reference: string; amountInCents: number },
  tx: WompiTransaction,
): WompiJudgement {
  if (tx.reference !== attempt.reference) return "MISMATCH";
  if (tx.status === "PENDING") return "PENDING";
  if (tx.status !== "APPROVED") return "FAILED";
  if (tx.currency !== order.currency) return "MISMATCH";
  if (tx.amountInCents !== attempt.amountInCents || tx.amountInCents !== order.totalCents) return "MISMATCH";
  return "APPROVED";
}

export type WompiReferenceVerdict = "APPROVED" | "PENDING" | "FAILED" | "NONE";

/** Veredicto de una referencia según TODAS sus transacciones (ya filtradas por referencia). */
export function judgeWompiReference(txs: ReadonlyArray<Pick<WompiTransaction, "status">>): WompiReferenceVerdict {
  if (txs.length === 0) return "NONE";
  if (txs.some((t) => t.status === "APPROVED")) return "APPROVED";
  if (txs.some((t) => t.status === "PENDING")) return "PENDING";
  return "FAILED";
}

/**
 * Estados de un intento que todavía puede cambiar con lo que diga Wompi: los fallidos y los
 * vencidos sin transacción se vuelven a mirar durante 48 h (puede entrar otra transacción con
 * la misma referencia). APPROVED y DUPLICATE no se tocan nunca.
 */
export const REOPENABLE_ATTEMPT_STATUSES = ["PENDING", "DECLINED", "VOIDED", "ERROR", "EXPIRED"] as const;

export type WompiAttemptCheckStatus = "PENDING" | "DECLINED" | "VOIDED" | "ERROR";

export type WompiConfirmResult = "PAID" | "DUPLICATE" | "PENDING" | "FAILED" | "MISMATCH";

type DuplicateProvider = "WOMPI" | "MERCADO_PAGO";

export type DuplicateNotice = {
  orderId: number;
  provider: DuplicateProvider;
  /** Id de la transacción de Wompi o del pago de Mercado Pago que entró de más. */
  paymentId: string;
  /** Monto ya formateado, o null si no se conoce. */
  amountLabel: string | null;
  /**
   * Por qué sobra: el pedido ya estaba pagado (por defecto) o estaba cancelado/devuelto y no se
   * entregó nada (`orderStatus` = CANCELED, REFUNDED, …).
   */
  reason?: "ALREADY_PAID" | "NOT_PAYABLE";
  orderStatus?: string;
};

/** Estados en los que un pedido se puede pagar (igual que Mercado Pago: el resto es `order_not_payable`). */
export const PAYABLE_ORDER_STATUSES = ["PENDING", "FAILED"] as const;

function isPayable(status: string): boolean {
  return (PAYABLE_ORDER_STATUSES as readonly string[]).includes(status);
}

export type WompiConfirmDeps = {
  loadAttempt: (attemptId: string) => Promise<{
    id: string;
    orderId: number;
    reference: string;
    amountInCents: number;
    status: string;
    wompiTransactionId: string | null;
  } | null>;
  loadOrder: (orderId: number) => Promise<{ id: number; status: string; totalCents: number; currency: string } | null>;
  /**
   * Anota la consulta. Con `status` deja el intento en ese estado sólo si está en
   * REOPENABLE_ATTEMPT_STATUSES (nunca pisa APPROVED ni DUPLICATE).
   */
  recordCheck: (attemptId: string, status?: WompiAttemptCheckStatus) => Promise<void>;
  /** Deja lista la entrega digital (idempotente), igual que Mercado Pago antes de marcar PAID. */
  prepareDelivery: (orderId: number) => Promise<void>;
  /**
   * En una transacción: pasa el pedido a PAID sólo si está PENDING o FAILED y, si lo pasó, deja el intento
   * APPROVED con esta transacción. true = esta llamada pagó el pedido.
   */
  payOrderIfUnpaid: (p: { orderId: number; attemptId: string; transactionId: string }) => Promise<boolean>;
  /** ¿Esta transacción es la que ya pagó el pedido (intento APPROVED con ese id)? */
  isPayingTransaction: (transactionId: string) => Promise<boolean>;
  /** Intento DUPLICATE con la transacción (no pisa un intento APPROVED). */
  markDuplicate: (attemptId: string, transactionId: string) => Promise<void>;
  applyCommission: (orderId: number) => Promise<void>;
  rewardReferrer: (orderId: number, transactionId: string) => Promise<void>;
  /** Auditoría, comprobante, entrega por WhatsApp, aviso al fotógrafo, diseños: lo mismo que Mercado Pago. */
  runPaidSideEffects: (orderId: number, transactionId: string) => Promise<void>;
  notifyDuplicate: (notice: DuplicateNotice) => Promise<void>;
};

async function safely(label: string, orderId: number, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    console.error(`[intl-wompi] ${label}`, { orderId, err: err instanceof Error ? err.message : String(err) });
  }
}

/** Monto de una transacción de Wompi para mostrar (los pesos colombianos van en centavos). */
function wompiAmountLabel(tx: WompiTransaction): string | null {
  if (!tx.currency || !Number.isFinite(tx.amountInCents)) return null;
  try {
    return `${formatMoney(tx.amountInCents, tx.currency)} ${tx.currency}`;
  } catch {
    return null;
  }
}

/**
 * Confirma un intento con TODAS las transacciones de su referencia (las que devuelve Wompi al
 * buscar por referencia). Nunca marca el intento como fallido por una sola transacción si hay
 * otra pendiente o aprobada.
 */
export async function confirmWompiReference(
  attemptId: string,
  txs: ReadonlyArray<WompiTransaction>,
  deps?: WompiConfirmDeps,
): Promise<WompiConfirmResult> {
  const d = deps ?? (await defaultConfirmDeps());
  const attempt = await d.loadAttempt(attemptId);
  const order = attempt ? await d.loadOrder(attempt.orderId) : null;
  if (!attempt || !order) {
    console.warn("[intl-wompi] intento o pedido inexistente", { attemptId, transactionIds: txs.map((t) => t.id) });
    return "MISMATCH";
  }

  const own = txs.filter((t) => t.reference === attempt.reference);
  const foreign = txs.filter((t) => t.reference !== attempt.reference);
  if (foreign.length > 0) {
    console.warn("[intl-wompi] transacciones con otra referencia (no cuentan para el intento)", {
      orderId: order.id,
      reference: attempt.reference,
      transactions: foreign.map((t) => ({ id: t.id, reference: t.reference, status: t.status })),
    });
  }
  if (own.length === 0 && foreign.length > 0) return "MISMATCH";

  const verdict = judgeWompiReference(own);
  if (verdict === "APPROVED") {
    let best: WompiConfirmResult | null = null;
    for (const tx of own.filter((t) => t.status === "APPROVED")) {
      const r = await confirmApprovedTransaction(attempt, order, tx, d);
      best = pickResult(best, r);
    }
    return best ?? "MISMATCH";
  }
  if (verdict === "PENDING" || verdict === "NONE") {
    // Sin transacciones todavía o alguna esperando al banco: el intento sigue (o vuelve a) PENDING.
    await d.recordCheck(attempt.id, verdict === "PENDING" ? "PENDING" : undefined);
    return "PENDING";
  }
  // Todas fallaron: el intento queda con el estado de la última que devolvió Wompi.
  const last = own[own.length - 1];
  const failed: WompiAttemptCheckStatus =
    last.status === "VOIDED" || last.status === "ERROR" ? last.status : "DECLINED";
  await d.recordCheck(attempt.id, failed);
  return "FAILED";
}

const RESULT_RANK: Record<WompiConfirmResult, number> = { PAID: 4, DUPLICATE: 3, MISMATCH: 2, PENDING: 1, FAILED: 0 };

function pickResult(a: WompiConfirmResult | null, b: WompiConfirmResult): WompiConfirmResult {
  return a == null || RESULT_RANK[b] > RESULT_RANK[a] ? b : a;
}

type LoadedAttempt = NonNullable<Awaited<ReturnType<WompiConfirmDeps["loadAttempt"]>>>;
type LoadedOrder = NonNullable<Awaited<ReturnType<WompiConfirmDeps["loadOrder"]>>>;

/** Una transacción APROBADA de la referencia: paga el pedido (una sola vez) o se avisa como pago de más. */
async function confirmApprovedTransaction(
  attempt: LoadedAttempt,
  order: LoadedOrder,
  tx: WompiTransaction,
  d: WompiConfirmDeps,
): Promise<WompiConfirmResult> {
  const verdict = judgeWompiTransaction(order, attempt, tx);
  if (verdict !== "APPROVED") {
    // El intento no pasa a APPROVED y el pedido no se toca: queda en el log para revisarlo.
    console.warn("[intl-wompi] la transacción no coincide con el intento", {
      orderId: order.id,
      reference: attempt.reference,
      transactionId: tx.id,
      txReference: tx.reference,
      txStatus: tx.status,
      txAmountInCents: tx.amountInCents,
      txCurrency: tx.currency,
      expectedAmountInCents: attempt.amountInCents,
      orderTotalCents: order.totalCents,
      orderCurrency: order.currency,
    });
    return "MISMATCH";
  }

  const current = (await d.loadOrder(order.id)) ?? order;
  if (isPayable(current.status)) await d.prepareDelivery(order.id);
  const won = await d.payOrderIfUnpaid({ orderId: order.id, attemptId: attempt.id, transactionId: tx.id });
  if (won) {
    await safely("no se pudo descontar la comisión del saldo", order.id, () => d.applyCommission(order.id));
    await safely("no se pudo acreditar el premio por recomendar", order.id, () => d.rewardReferrer(order.id, tx.id));
    await safely("falló la entrega o los avisos del pedido pagado", order.id, () => d.runPaidSideEffects(order.id, tx.id));
    return "PAID";
  }

  if (await d.isPayingTransaction(tx.id)) {
    // La misma transacción otra vez (página + cron): ya está pagado. Igual que Mercado Pago con un
    // pedido ya pagado, se reintenta la comisión y el premio (no se descuentan dos veces).
    await safely("reintento de descuento de comisión falló", order.id, () => d.applyCommission(order.id));
    await safely("reintento del premio por recomendar falló", order.id, () => d.rewardReferrer(order.id, tx.id));
    return "PAID";
  }

  // No se entrega: o ya estaba pagado con otra transacción, o está cancelado/devuelto.
  const now = await d.loadOrder(order.id);
  const currentStatus = now?.status ?? order.status;
  await d.markDuplicate(attempt.id, tx.id);
  await safely("no se pudo avisar el pago de más", order.id, () =>
    d.notifyDuplicate({
      orderId: order.id,
      provider: "WOMPI",
      paymentId: tx.id,
      amountLabel: wompiAmountLabel(tx),
      reason: currentStatus === "PAID" ? "ALREADY_PAID" : "NOT_PAYABLE",
      orderStatus: currentStatus,
    }),
  );
  return "DUPLICATE";
}

// ── Pago doble entre medios: llega Mercado Pago sobre un pedido pagado con Wompi ──

export type MpApprovalOnPaidOrder = "DUPLICATE_OTHER_PROVIDER" | "SAME_PROVIDER";

/**
 * Pedido ya pagado y aprueba Mercado Pago. Si el pago que quedó fue de Wompi, el de Mercado Pago
 * sobra (DUPLICATE_OTHER_PROVIDER). Si no, sigue la lógica de siempre de Mercado Pago.
 */
export function mpApprovalOnPaidOrder(
  order: { mpPaymentId: string | null; checkoutPaymentSource: string; payingWompiTransactionId: string | null },
  incomingPaymentId: string | number,
): MpApprovalOnPaidOrder {
  const original = String(order.mpPaymentId ?? "").trim();
  if (original && original === String(incomingPaymentId ?? "").trim()) return "SAME_PROVIDER";
  if (order.payingWompiTransactionId) return "DUPLICATE_OTHER_PROVIDER";
  if (order.checkoutPaymentSource === "WOMPI" && !original) return "DUPLICATE_OTHER_PROVIDER";
  return "SAME_PROVIDER";
}

export type MpOnPaidIntlOrderDeps = {
  findPayingWompiTransaction: (orderId: number) => Promise<string | null>;
  /**
   * El pago de Mercado Pago aprobado y de ESTE pedido; null si Mercado Pago dice que no lo es
   * (no aprobado u otro pedido). Lanza si no se pudo LEER el pago: entonces se pide reintento.
   */
  verifyMpPayment: () => Promise<{ amountStored: number; currency: string } | null>;
  notifyDuplicate: (notice: DuplicateNotice) => Promise<void>;
};

export async function handleMpApprovalOnPaidIntlOrder(
  p: { orderId: number; paymentId: string; order: { mpPaymentId: string | null; checkoutPaymentSource: string } },
  d: MpOnPaidIntlOrderDeps,
): Promise<
  | { kind: "SAME_PROVIDER" }
  | { kind: "DUPLICATE_OTHER_PROVIDER"; originalPaymentId: string; notified: boolean }
  /** No se pudo leer el pago en Mercado Pago: el webhook tiene que reintentar (si no, el pago de más no se avisa nunca). */
  | { kind: "RETRY_LATER" }
> {
  let paying: string | null;
  try {
    paying = await d.findPayingWompiTransaction(p.orderId);
  } catch (err) {
    // Sin poder leer los intentos de Wompi se sigue como siempre con Mercado Pago.
    console.error("[intl-wompi] no se pudieron leer los intentos de Wompi del pedido", {
      orderId: p.orderId,
      err: err instanceof Error ? err.message : String(err),
    });
    return { kind: "SAME_PROVIDER" };
  }
  const kind = mpApprovalOnPaidOrder({ ...p.order, payingWompiTransactionId: paying }, p.paymentId);
  if (kind === "SAME_PROVIDER") return { kind };
  const originalPaymentId = paying ?? "wompi";
  // Sólo se avisa si Mercado Pago confirma que es un pago aprobado de este pedido.
  let pay: { amountStored: number; currency: string } | null;
  try {
    pay = await d.verifyMpPayment();
  } catch (err) {
    console.error("[duplicate-payment] no se pudo leer el pago en Mercado Pago; se pide reintento", {
      orderId: p.orderId,
      paymentId: p.paymentId,
      err: err instanceof Error ? err.message : String(err),
    });
    return { kind: "RETRY_LATER" };
  }
  if (!pay) return { kind, originalPaymentId, notified: false };
  let amountLabel: string | null = null;
  try {
    amountLabel = `${formatMoney(pay.amountStored, pay.currency)} ${pay.currency}`;
  } catch {
    amountLabel = null;
  }
  await d.notifyDuplicate({
    orderId: p.orderId,
    provider: "MERCADO_PAGO",
    paymentId: p.paymentId,
    amountLabel,
    reason: "ALREADY_PAID",
  });
  return { kind, originalPaymentId, notified: true };
}

/** Monto de un pago de Mercado Pago (unidades mayores) al valor guardado de la moneda. */
export function mpAmountToStored(transactionAmount: number, currency: string): number {
  return majorToStored(Number(transactionAmount), currency);
}

// ── Aviso de pago de más ──────────────────────────────────────────────────

export function wompiDuplicateIdempotencyKey(
  provider: DuplicateProvider,
  paymentId: string,
  recipient: "admin" | "photographer",
): string {
  return `${provider === "WOMPI" ? "wompi" : "mp"}-duplicate:${paymentId}:${recipient}`;
}

const PROVIDER_LABEL: Record<DuplicateProvider, string> = { WOMPI: "Wompi", MERCADO_PAGO: "Mercado Pago" };
const PROVIDER_PANEL: Record<DuplicateProvider, string> = {
  WOMPI: "tu panel de Wompi",
  MERCADO_PAGO: "tu cuenta de Mercado Pago",
};

export type CrossProviderDuplicateInput = {
  orderId: number;
  albumTitle: string | null;
  buyerEmail: string;
  buyerName: string | null;
  provider: DuplicateProvider;
  paymentId: string;
  amountLabel: string | null;
  reason?: "ALREADY_PAID" | "NOT_PAYABLE";
  orderStatus?: string;
};

const STATUS_LABEL: Record<string, string> = { CANCELED: "cancelado", REFUNDED: "devuelto" };

export function buildCrossProviderDuplicateEmail(
  recipient: "admin" | "photographer",
  input: CrossProviderDuplicateInput,
  photographerName?: string | null,
): { subject: string; body: string } {
  const provider = PROVIDER_LABEL[input.provider];
  const album = input.albumTitle ? ` del álbum "${input.albumTitle}"` : "";
  const notPayable = input.reason === "NOT_PAYABLE";
  const statusLabel = STATUS_LABEL[input.orderStatus ?? ""] ?? "cancelado o devuelto";
  const panel = input.provider === "WOMPI" ? "panel de Wompi" : "cuenta de Mercado Pago";
  const details =
    `Pedido: #${input.orderId}${album}\n` +
    `Pago de más: ${provider}, ${input.provider === "WOMPI" ? "transacción" : "pago"} ${input.paymentId}\n` +
    `Monto: ${input.amountLabel ?? "(monto no disponible)"}\n` +
    `Comprador: ${[input.buyerName, input.buyerEmail].filter(Boolean).join(" · ")}`;

  if (notPayable) {
    if (recipient === "admin") {
      return {
        subject: `[Pago a devolver] Pedido #${input.orderId} ${statusLabel}: entró un pago por ${provider}`,
        body:
          `Entró un pago por ${provider} para el pedido #${input.orderId}, que está ${statusLabel}. ` +
          `No se entregaron fotos ni se marcó el pedido como pagado.\n\n` +
          `${details}\n\n` +
          `Qué hacer: el fotógrafo tiene que devolver ese pago desde su ${panel} (el dinero entró a su cuenta). ` +
          `Le mandamos el mismo aviso.`,
      };
    }
    return {
      subject: `Entró un pago para el pedido #${input.orderId}, que está ${statusLabel}`,
      body:
        `Hola ${photographerName || "fotógrafo/a"},\n\n` +
        `Entró un pago por ${provider} para el pedido #${input.orderId}${album}, que está ${statusLabel}. ` +
        `No se entregaron las fotos.\n\n` +
        `${details}\n\n` +
        `Qué hacer: devuelve ese pago desde ${PROVIDER_PANEL[input.provider]}, buscando ` +
        `${input.provider === "WOMPI" ? "la transacción" : "el pago"} ${input.paymentId}. ` +
        `Si tienes dudas, responde este correo y te ayudamos.\n\n` +
        `Saludos,\nComprameLaFoto`,
    };
  }

  if (recipient === "admin") {
    return {
      subject: `[Pago de más] Pedido #${input.orderId}: entró otro pago por ${provider}`,
      body:
        `El pedido #${input.orderId} ya estaba pagado y entró otro pago por ${provider}. ` +
        `Las fotos se entregaron una sola vez; el sistema no aplicó este pago a ningún pedido ni lo devolvió.\n\n` +
        `${details}\n\n` +
        `Qué hacer: el fotógrafo tiene que devolver el pago de más desde su ${input.provider === "WOMPI" ? "panel de Wompi" : "cuenta de Mercado Pago"} ` +
        `(el dinero entró a su cuenta). Le mandamos el mismo aviso.`,
    };
  }
  return {
    subject: `Entró un pago de más en el pedido #${input.orderId}`,
    body:
      `Hola ${photographerName || "fotógrafo/a"},\n\n` +
      `El pedido #${input.orderId}${album} ya estaba pagado y entró otro pago por ${provider}. ` +
      `Las fotos se entregaron una sola vez.\n\n` +
      `${details}\n\n` +
      `Qué hacer: devuelve el pago de más desde ${PROVIDER_PANEL[input.provider]}, buscando ` +
      `${input.provider === "WOMPI" ? "la transacción" : "el pago"} ${input.paymentId}. ` +
      `Si tienes dudas, responde este correo y te ayudamos.\n\n` +
      `Saludos,\nComprameLaFoto`,
  };
}

/** Encola el aviso de pago de más al admin y al fotógrafo (idempotente por pago). Nunca tira. */
export async function queueCrossProviderDuplicateNotice(notice: DuplicateNotice): Promise<void> {
  console.error("[duplicate-payment]", {
    orderId: notice.orderId,
    provider: notice.provider,
    paymentId: notice.paymentId,
    amount: notice.amountLabel,
    reason: notice.reason ?? "ALREADY_PAID",
    orderStatus: notice.orderStatus,
  });
  try {
    const [{ prisma }, { queueEmail }, { registerAuditEvent }] = await Promise.all([
      import("@/lib/prisma"),
      import("@/lib/email-queue"),
      import("@/lib/antifraud/audit"),
    ]);
    const order = await prisma.order.findUnique({
      where: { id: notice.orderId },
      select: {
        albumId: true,
        buyerEmail: true,
        buyerName: true,
        album: { select: { title: true, user: { select: { name: true, email: true } } } },
      },
    });
    const input: CrossProviderDuplicateInput = {
      orderId: notice.orderId,
      albumTitle: order?.album?.title ?? null,
      buyerEmail: order?.buyerEmail ?? "(sin email)",
      buyerName: order?.buyerName ?? null,
      provider: notice.provider,
      paymentId: notice.paymentId,
      amountLabel: notice.amountLabel,
      reason: notice.reason,
      orderStatus: notice.orderStatus,
    };
    // Mismo destinatario que el aviso de pago duplicado de Mercado Pago.
    const adminEmail = process.env.ADMIN_EMAIL || "admin@compramelafoto.com";
    const adminMail = buildCrossProviderDuplicateEmail("admin", input);
    const adminQueued = await queueEmail({
      to: adminEmail,
      subject: adminMail.subject,
      body: adminMail.body,
      priority: 1,
      idempotencyKey: wompiDuplicateIdempotencyKey(notice.provider, notice.paymentId, "admin"),
    });
    if (adminQueued.queued && order) {
      await registerAuditEvent({
        targetOrderType: "ALBUM_ORDER",
        targetOrderId: notice.orderId,
        targetAlbumId: order.albumId,
        eventType: "PAYMENT_DUPLICATE",
        metadata: {
          provider: notice.provider,
          duplicatePaymentId: notice.paymentId,
          amount: notice.amountLabel,
          reason: notice.reason ?? "ALREADY_PAID",
          orderStatus: notice.orderStatus ?? null,
        },
      });
    }
    const photographer = order?.album?.user;
    if (photographer?.email) {
      const mail = buildCrossProviderDuplicateEmail("photographer", input, photographer.name);
      await queueEmail({
        to: photographer.email,
        subject: mail.subject,
        body: mail.body,
        priority: 2,
        idempotencyKey: wompiDuplicateIdempotencyKey(notice.provider, notice.paymentId, "photographer"),
      });
    }
  } catch (err) {
    console.error("[duplicate-payment] no se pudo registrar o avisar", {
      orderId: notice.orderId,
      paymentId: notice.paymentId,
      err: err instanceof Error ? err.message : String(err),
    });
  }
}

// ── Vuelta del comprador desde Wompi ─────────────────────────────────────

export type WompiReturnState = "PAID" | "PENDING" | "FAILED";

export type CheckWompiReturnDeps = {
  loadAttempts: (orderId: number) => Promise<
    Array<{
      id: string;
      reference: string;
      status: string;
      wompiTransactionId: string | null;
      collectionAccountId: string;
      attemptNumber: number;
      createdAt: Date;
    }>
  >;
  /** Estado actual del pedido, o null si no existe. */
  loadOrderStatus: (orderId: number) => Promise<string | null>;
  resolveCollector: (accountId: string) => Promise<{ env: IntlPaymentsEnvironment; privateKey: string } | null>;
  /** Todas las transacciones de una referencia (una sola consulta a Wompi). */
  findTransactions: (
    reference: string,
    creds: { env: IntlPaymentsEnvironment; privateKey: string },
  ) => Promise<WompiTransaction[]>;
  confirm: (attemptId: string, txs: WompiTransaction[]) => Promise<WompiConfirmResult>;
  now: () => Date;
};

const TX_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

/** Mismo plazo que el cron: un intento de más de 48 h ya no se consulta. */
const RETURN_CHECK_MAX_AGE_MS = 48 * 60 * 60 * 1000;

const STATE_FOR: Record<Exclude<WompiConfirmResult, "DUPLICATE">, WompiReturnState> = {
  PAID: "PAID",
  PENDING: "PENDING",
  FAILED: "FAILED",
  // Sólo pasa con una transacción APROBADA (se cobró): no se le ofrece pagar otra vez; queda en el
  // log para revisarlo.
  MISMATCH: "PENDING",
};

/** Pago que entró pero no se aplicó: si el pedido está pagado es «pago recibido»; si no, queda en revisión. */
function stateForUnappliedPayment(orderStatus: string | null): WompiReturnState {
  return orderStatus === "PAID" ? "PAID" : "PENDING";
}

/**
 * Estado del pago con el que volvió el comprador. Es pública (cualquiera puede probar un número
 * de pedido), así que consulta a Wompi a lo sumo UNA vez por pedido —con la clave privada de la
 * cuenta del intento— y sólo si el pedido no está pagado y tiene un intento de menos de 48 h que
 * todavía puede cambiar (pendiente, fallido o vencido sin transacción). Juzga la REFERENCIA del
 * último de esos intentos con todas sus transacciones (tarjeta rechazada + PSE en el mismo widget).
 * No devuelve el link de descarga: las fotos van por correo (el comprobante de siempre).
 */
export async function checkWompiReturn(
  orderId: number,
  transactionId: string,
  deps?: CheckWompiReturnDeps,
): Promise<{ state: WompiReturnState; downloadUrl?: string }> {
  if (!Number.isInteger(orderId) || orderId <= 0 || !TX_ID_RE.test(transactionId)) return { state: "FAILED" };
  const d = deps ?? (await defaultReturnDeps());
  const [attempts, orderStatus] = await Promise.all([d.loadAttempts(orderId), d.loadOrderStatus(orderId)]);
  if (attempts.length === 0 || orderStatus == null) return { state: "FAILED" };

  const known = attempts.find((a) => a.wompiTransactionId === transactionId);
  if (known && (known.status === "APPROVED" || known.status === "DUPLICATE")) {
    return { state: stateForUnappliedPayment(orderStatus) };
  }
  // Sin consultar a Wompi: ya pagado.
  if (orderStatus === "PAID") return { state: "PAID" };

  const nowMs = d.now().getTime();
  const open = attempts.filter(
    (a) =>
      (REOPENABLE_ATTEMPT_STATUSES as readonly string[]).includes(a.status) &&
      nowMs - a.createdAt.getTime() < RETURN_CHECK_MAX_AGE_MS,
  );
  if (open.length === 0) return { state: "FAILED" };

  const latest = open.reduce((a, b) => (b.attemptNumber > a.attemptNumber ? b : a));
  const creds = await d.resolveCollector(latest.collectionAccountId);
  if (!creds) {
    console.warn("[intl-wompi] sin cuenta de Wompi para consultar la vuelta", { orderId });
    return { state: "PENDING" };
  }
  const txs = await d.findTransactions(latest.reference, creds);
  const result = await d.confirm(latest.id, txs);
  if (result === "PAID") return { state: "PAID" };
  if (result === "DUPLICATE") return { state: stateForUnappliedPayment(await d.loadOrderStatus(orderId)) };
  // La transacción con la que volvió todavía no aparece en la referencia: se sigue esperando
  // (nunca se le dice «rechazado» sin haberla visto).
  if (!txs.some((t) => t.id === transactionId)) return { state: "PENDING" };
  return { state: STATE_FOR[result] };
}

// ── Dependencias reales ──────────────────────────────────────────────────

async function defaultConfirmDeps(): Promise<WompiConfirmDeps> {
  const [
    { prisma },
    { ensureDigitalDelivery },
    { applyIntlCommission, commissionForOrder },
    { applyIntlReferralReward },
    { runAlbumOrderPaidSideEffects },
    { registerAuditEvent },
    { ensureAlbumPackDesignsForPaidOrder },
    { ensureProductDesignsForPaidOrder },
  ] = await Promise.all([
    import("@/lib/prisma"),
    import("@/lib/digital-delivery"),
    import("./intl-finalize"),
    import("./intl-referral"),
    import("@/lib/mercadopago/finalize-album-order-mp-approved"),
    import("@/lib/antifraud/audit"),
    import("@/lib/design-v2/album-pack-designs"),
    import("@/lib/compra-directa/disenos-al-pagar"),
  ]);
  return {
    loadAttempt: (id) =>
      prisma.clfWompiAttempt.findUnique({
        where: { id },
        select: { id: true, orderId: true, reference: true, amountInCents: true, status: true, wompiTransactionId: true },
      }),
    loadOrder: (orderId) =>
      prisma.order.findUnique({
        where: { id: orderId },
        select: { id: true, status: true, totalCents: true, currency: true },
      }),
    recordCheck: async (attemptId, status) => {
      if (status) {
        await prisma.clfWompiAttempt.updateMany({
          where: { id: attemptId, status: { in: [...REOPENABLE_ATTEMPT_STATUSES] } },
          data: { status, checkedAt: new Date() },
        });
      } else {
        await prisma.clfWompiAttempt.updateMany({ where: { id: attemptId }, data: { checkedAt: new Date() } });
      }
    },
    prepareDelivery: async (orderId) => {
      await ensureDigitalDelivery(orderId);
    },
    payOrderIfUnpaid: async ({ orderId, attemptId, transactionId }) => {
      const o = await prisma.order.findUnique({
        where: { id: orderId },
        select: { pricingSnapshot: true, platformCommissionCents: true },
      });
      // Comisión en moneda local congelada al crear el pedido (igual que Mercado Pago).
      const platformCommissionCents =
        commissionForOrder(o?.pricingSnapshot)?.commissionStored ?? Number(o?.platformCommissionCents ?? 0);
      return prisma.$transaction(async (db) => {
        const res = await db.order.updateMany({
          where: { id: orderId, status: { in: [...PAYABLE_ORDER_STATUSES] } },
          data: { status: "PAID", platformCommissionCents, checkoutPaymentSource: "WOMPI" },
        });
        if (res.count !== 1) return false;
        await db.clfWompiAttempt.update({
          where: { id: attemptId },
          data: { status: "APPROVED", wompiTransactionId: transactionId, checkedAt: new Date() },
        });
        return true;
      });
    },
    isPayingTransaction: async (transactionId) =>
      (await prisma.clfWompiAttempt.count({ where: { wompiTransactionId: transactionId, status: "APPROVED" } })) > 0,
    markDuplicate: async (attemptId, transactionId) => {
      try {
        await prisma.clfWompiAttempt.updateMany({
          where: { id: attemptId, status: { not: "APPROVED" } },
          data: { status: "DUPLICATE", wompiTransactionId: transactionId, checkedAt: new Date() },
        });
      } catch (err) {
        if ((err as { code?: string })?.code !== "P2002") throw err;
      }
    },
    applyCommission: async (orderId) => {
      await applyIntlCommission(orderId);
    },
    rewardReferrer: async (orderId, transactionId) => {
      const res = await applyIntlReferralReward({ orderId, paymentId: transactionId });
      if (res.status === "CREATED_USD" || res.status === "CREATED_ARS") {
        console.info("[intl-referral] premio acreditado", { orderId, ...res });
      }
    },
    runPaidSideEffects: async (orderId, transactionId) => {
      const order = await prisma.order.findUnique({
        where: { id: orderId },
        select: { albumId: true, origin: true, items: { select: { productType: true } } },
      });
      if (!order) return;
      for (const eventType of ["PAYMENT_APPROVED", "CUSTOMER_DATA_RELEASED", "ORDER_ITEMS_RELEASED"] as const) {
        await registerAuditEvent({
          targetOrderType: "ALBUM_ORDER",
          targetOrderId: orderId,
          targetAlbumId: order.albumId,
          eventType,
          ...(eventType === "PAYMENT_APPROVED" ? { metadata: { provider: "WOMPI", wompiTransactionId: transactionId } } : {}),
        });
      }
      await runAlbumOrderPaidSideEffects({
        orderId,
        origin: order.origin,
        items: order.items ?? [],
        paymentRef: transactionId,
      });
      try {
        await ensureAlbumPackDesignsForPaidOrder(orderId);
      } catch (err) {
        console.error("[design_v2] armado de diseños del pedido falló", { orderId, err });
      }
      try {
        await ensureProductDesignsForPaidOrder(orderId);
      } catch (err) {
        console.error("[compra-directa] armado del librito del pedido falló", { orderId, err });
      }
    },
    notifyDuplicate: queueCrossProviderDuplicateNotice,
  };
}

/** Intento de Wompi que pagó el pedido (su transacción), o null. */
export async function findPayingWompiTransaction(orderId: number): Promise<string | null> {
  const { prisma } = await import("@/lib/prisma");
  const a = await prisma.clfWompiAttempt.findFirst({
    where: { orderId, status: "APPROVED" },
    select: { wompiTransactionId: true },
  });
  return a?.wompiTransactionId ?? null;
}

async function defaultReturnDeps(): Promise<CheckWompiReturnDeps> {
  const [{ prisma }, { resolveWompiCollectorByAccountId }, { findWompiTransactionsByReference }] = await Promise.all([
    import("@/lib/prisma"),
    import("./intl-collector-token"),
    import("./wompi"),
  ]);
  return {
    loadAttempts: (orderId) =>
      prisma.clfWompiAttempt.findMany({
        where: { orderId },
        select: {
          id: true,
          reference: true,
          status: true,
          wompiTransactionId: true,
          collectionAccountId: true,
          attemptNumber: true,
          createdAt: true,
        },
      }),
    loadOrderStatus: async (orderId) =>
      (await prisma.order.findUnique({ where: { id: orderId }, select: { status: true } }))?.status ?? null,
    resolveCollector: async (accountId) => {
      const c = await resolveWompiCollectorByAccountId(accountId);
      return c ? { env: c.environment, privateKey: c.secret.privateKey } : null;
    },
    findTransactions: (reference, creds) => findWompiTransactionsByReference(reference, creds),
    confirm: (attemptId, txs) => confirmWompiReference(attemptId, txs),
    now: () => new Date(),
  };
}
