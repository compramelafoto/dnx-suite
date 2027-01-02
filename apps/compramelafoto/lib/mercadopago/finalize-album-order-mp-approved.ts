import { OrderOrigin, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  clientTotalFromPhotographerBaseArs,
  resolveClientMarketplaceFeePercent,
} from "@/lib/pricing/client-price";
import { feeFromTotal } from "@/lib/pricing/fee-formula";
import { getPaymentById, type PaymentInfo } from "@/lib/mercadopago";
import { resolvePlatformCommissionPercent } from "@/lib/services/commissionService";
import { scheduleCheckoutFeeShadowCompare } from "@/lib/pricing/checkout-fee-shadow";
import { ensureDigitalDelivery } from "@/lib/digital-delivery";
import {
  queueOrderConfirmationEmail,
  queuePhotographerOrderNotification,
  queuePhotographerPrintOrderNotification,
} from "@/lib/order-confirmation-email";
import { deliverOrderByWhatsApp } from "@/lib/whatsapp/sendOrderDelivery";
import { registerAuditEvent } from "@/lib/antifraud/audit";
import { consumeReferralEarningsForDiscount } from "@/lib/referral/consume-referral-earnings-discount";
import { createReferralEarningsForPaidSale } from "@/lib/referral/create-referral-earnings-for-paid-sale";
import { buildPreventaPackSnapshotV1 } from "@/lib/preventa-canjeable/preventa-pack-snapshot-v1";
import {
  createPackAccessTokenForOrder,
  ensurePackAccessTokenForOrder,
} from "@/lib/preventa-canjeable/pack-access-tokens";
import { queuePreventaPackAccessEmail } from "@/lib/order-confirmation-email";
import { familiaRecibeAvisoDelCanje } from "@/lib/preventa-canjeable/avisos-canje-del-fotografo";
import {
  readPackDefinitionIdFromOrderPricingSnapshot,
  readPackDefinitionIdFromPaymentMetadata,
} from "@/lib/preventa-canjeable/order-checkout-kind";
import { getAlbumOrderFulfillmentFromItems } from "@/lib/order-fulfillment";
import { createOrganizerCommissionForPaidOrder } from "@/lib/school-organizer-commission";
import { ensureEventOrganizerCommissionSnapshotForPaidOrder } from "@/lib/event-organizer-commission-snapshot";
import { resolveAlbumOrderMpAccessTokenByOrderId } from "@/lib/mercadopago/resolve-album-order-mp-credentials";
import { ensureAlbumPackDesignsForPaidOrder } from "@/lib/design-v2/album-pack-designs";
import { ensureProductDesignsForPaidOrder } from "@/lib/compra-directa/disenos-al-pagar";
import { classifyApprovedPaymentOnAlbumOrder } from "@/lib/mercadopago/duplicate-album-order-payment-rules";
import { reportDuplicateAlbumOrderPayment } from "@/lib/mercadopago/duplicate-album-order-payment";
import { reportFirstSaleIfAny } from "@/lib/meta-capi";
import { shouldUseIntlFlow } from "@/lib/international/intl-order";
import { applyIntlCommission, checkIntlPayment, commissionForOrder } from "@/lib/international/intl-finalize";
import { applyIntlReferralReward } from "@/lib/international/intl-referral";
import {
  findPayingWompiTransaction,
  handleMpApprovalOnPaidIntlOrder,
  mpAmountToStored,
  queueCrossProviderDuplicateNotice,
} from "@/lib/international/intl-wompi-confirm";

/**
 * Error que pide reintento: un pago de Mercado Pago sobre un pedido ya pagado con Wompi que no se
 * pudo leer en Mercado Pago. El webhook responde 503 y borra su marca de idempotencia.
 */
export const INTL_DUPLICATE_UNVERIFIED_ERROR = "intl_duplicate_unverified";

export type FinalizeAlbumOrderMpResult =
  | { ok: true; skipped: "already_paid"; orderId: number; paymentId: string }
  /**
   * El pedido ya estaba pagado con OTRO pago de Mercado Pago: cobro duplicado.
   * No se aplica ni se devuelve solo; se registra y se avisa al admin y al fotógrafo.
   */
  | {
      ok: true;
      skipped: "duplicate_payment";
      orderId: number;
      paymentId: string;
      originalPaymentId: string;
    }
  /**
   * El pago ya está asignado a OTRO pedido (p. ej. un duplicado que se resolvió a mano creando
   * un pedido nuevo con ese mpPaymentId, como el 4646): ya está resuelto, sin avisos.
   */
  | {
      ok: true;
      skipped: "payment_assigned_elsewhere";
      orderId: number;
      paymentId: string;
      assignedOrderId: number;
    }
  | { ok: true; applied: true; orderId: number; paymentId: string }
  | { ok: false; orderId: number; paymentId?: string; error: string };

function parseExternalReferenceOrderId(externalRef: string | undefined): number | null {
  if (!externalRef) return null;
  let oid = Number(externalRef);
  if (Number.isFinite(oid)) return oid;
  if (externalRef.includes(":")) {
    const match = externalRef.match(/:(\d+)$/);
    if (match) {
      oid = Number(match[1]);
      if (Number.isFinite(oid)) return oid;
    }
  }
  return null;
}

/**
 * Marca un pedido de álbum como PAID y dispara entrega digital, emails y efectos colaterales,
 * validando el pago en Mercado Pago. Usado por webhook y por reconciliación de pendientes.
 */
/**
 * Avisos y entregas de un pedido de álbum recién pagado: comprobante al comprador, entrega
 * por WhatsApp, espejo de impresión en PAID y aviso al fotógrafo. Lo usa la aprobación de
 * Mercado Pago y también el pedido que queda en $0 porque un combo pagado por fuera cubrió
 * todo (`lib/canje-externo`): los dos tienen que avisar exactamente igual.
 */
export async function runAlbumOrderPaidSideEffects(params: {
  orderId: number;
  origin: OrderOrigin;
  items: Array<{ productType: string }>;
  /** Id de pago de Mercado Pago, o la referencia del canje cuando no hubo pago. */
  paymentRef: string | null;
  /**
   * Carrito de evento (Split 1:N): el comprador recibe un solo comprobante por grupo, que se
   * encola aparte. Por defecto false: el resto de los pedidos sigue igual.
   */
  omitirComprobanteComprador?: boolean;
  /**
   * Canje que eligió el fotógrafo por la familia: al fotógrafo no se le avisa «pedido nuevo», y a
   * la familia sólo si trae digitales (el comprobante lleva el link de descarga). Ver
   * `familiaRecibeAvisoDelCanje`. El resto (espejo de impresión) sigue igual.
   */
  elegidoPorFotografo?: boolean;
}): Promise<void> {
  const suppressClientDeliveryForPreventaPackOnly =
    params.origin === OrderOrigin.PREVENTA_PACK && params.items.length === 0;
  const avisarAFamilia = !params.elegidoPorFotografo || familiaRecibeAvisoDelCanje(params.items);
  if (!suppressClientDeliveryForPreventaPackOnly && avisarAFamilia) {
    // Se espera a que quede en la cola: sin el await, la función podía terminar antes y el
    // comprobante se perdía sin rastro (pedido 3791, 03/10/2026). Si igual falla, el cron
    // horario lo vuelve a encolar (`lib/cron/reencolar-confirmaciones-pedido.ts`).
    if (!params.omitirComprobanteComprador) {
      try {
        await queueOrderConfirmationEmail(params.orderId);
      } catch (err) {
        console.error("Error encolando email de confirmación de pedido:", err);
      }
    }
    deliverOrderByWhatsApp(params.orderId).catch((err) =>
      console.error("Error en entrega WhatsApp post-compra:", err)
    );
  }

  const { hasDigitalItems, hasPrintItems: hasFulfillmentPrintItems } =
    getAlbumOrderFulfillmentFromItems(params.items);

  try {
    const tag = `ALBUM_ORDER:${params.orderId}`;
    await prisma.printOrder.updateMany({
      where: { tags: { has: tag } },
      data: {
        paymentStatus: "PAID",
        mpPaymentId: params.paymentRef,
        statusUpdatedAt: new Date(),
      },
    });

    if (params.elegidoPorFotografo) {
      // El fotógrafo eligió él mismo: no hace falta avisarle que tiene un pedido nuevo.
    } else if (!hasFulfillmentPrintItems) {
      queuePhotographerOrderNotification(params.orderId).catch((err) =>
        console.error("Error encolando email al fotógrafo (nuevo pedido):", err)
      );
    } else if (hasDigitalItems) {
      // Mixto: un solo mail con contexto digital + impresión (no duplicar mail de PrintOrder)
      queuePhotographerOrderNotification(params.orderId).catch((err) =>
        console.error("Error encolando email al fotógrafo (pedido mixto álbum):", err)
      );
    } else {
      const mirror = await prisma.printOrder.findFirst({
        where: { tags: { has: tag } },
        select: { id: true },
      });
      if (mirror?.id) {
        queuePhotographerPrintOrderNotification(mirror.id).catch((err) =>
          console.error("Error encolando email al fotógrafo (pedido impresión):", err)
        );
      } else {
        queuePhotographerOrderNotification(params.orderId).catch((err) =>
          console.error("Error encolando email al fotógrafo (nuevo pedido, sin espejo impresión):", err)
        );
      }
    }
  } catch (err: unknown) {
    console.error("Error actualizando PrintOrder espejo (PAID):", err);
  }

  // Campañas de Meta: si es la primera venta cobrada del fotógrafo, es un cliente ganado.
  // No lanza errores y no hace nada si la API de conversiones no está configurada.
  await reportFirstSaleIfAny(params.orderId);
}

export async function finalizeAlbumOrderMercadoPagoApproved(
  orderId: number,
  paymentId: string,
  options?: { accessTokenOverride?: string }
): Promise<FinalizeAlbumOrderMpResult> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      album: { select: { userId: true, eventId: true, isTest: true, selectedLabId: true } },
      items: { select: { productType: true } },
    },
  });

  if (!order) {
    return { ok: false, orderId, paymentId, error: "order_not_found" };
  }

  const collectorAccessToken =
    options?.accessTokenOverride ??
    (await resolveAlbumOrderMpAccessTokenByOrderId(orderId));

  if (order.status === "PAID") {
    // Pago doble entre medios: el pedido ya se pagó con Wompi y ahora aprueba Mercado Pago.
    // No se repite la entrega ni la comisión: se registra y se avisa para devolver el pago de más.
    if (shouldUseIntlFlow(order.currency)) {
      // Si algo falla acá (p. ej. la tabla de intentos de Wompi todavía no existe), se sigue
      // con la lógica de siempre de Mercado Pago: un reintento del webhook no puede romperse.
      let other: Awaited<ReturnType<typeof handleMpApprovalOnPaidIntlOrder>> = { kind: "SAME_PROVIDER" };
      try {
        other = await handleMpApprovalOnPaidIntlOrder(
          {
            orderId,
            paymentId: String(paymentId),
            order: { mpPaymentId: order.mpPaymentId, checkoutPaymentSource: order.checkoutPaymentSource },
          },
          {
            findPayingWompiTransaction,
            notifyDuplicate: queueCrossProviderDuplicateNotice,
            verifyMpPayment: async () => {
              let pay: PaymentInfo | null = null;
              try {
                pay = await getPaymentById(String(paymentId), { accessTokenOverride: collectorAccessToken });
              } catch {
                // Si tampoco se puede con el token por defecto, lanza: se pide reintento del webhook.
                pay = await getPaymentById(String(paymentId), {});
              }
              if (!pay || pay.status !== "approved") return null;
              if (parseExternalReferenceOrderId(pay.external_reference) !== orderId) return null;
              const currency = pay.currency_id || order.currency;
              return { amountStored: mpAmountToStored(pay.transaction_amount, currency), currency };
            },
          },
        );
      } catch (err: unknown) {
        console.error("[intl-wompi] no se pudo revisar el pago doble entre medios", {
          orderId,
          paymentId,
          err: err instanceof Error ? err.message : String(err),
        });
      }
      if (other.kind === "RETRY_LATER") {
        // Pago de Mercado Pago sobre un pedido pagado con Wompi que no se pudo leer: no se da por
        // resuelto (el cobro de más quedaría sin avisar); el webhook lo reintenta.
        return { ok: false, orderId, paymentId, error: INTL_DUPLICATE_UNVERIFIED_ERROR };
      }
      if (other.kind === "DUPLICATE_OTHER_PROVIDER") {
        return other.notified
          ? { ok: true, skipped: "duplicate_payment", orderId, paymentId, originalPaymentId: other.originalPaymentId }
          : { ok: true, skipped: "already_paid", orderId, paymentId };
      }
    }
    // CLF internacional: si el descuento de comisión falló la vez anterior, se reintenta.
    // applyIntlCommission no descuenta dos veces (índice único por pedido).
    if (shouldUseIntlFlow(order.currency)) {
      try {
        await applyIntlCommission(orderId);
      } catch (err: unknown) {
        console.error("[intl] reintento de descuento de comisión falló", { orderId, err });
      }
      await rewardIntlReferrer(orderId, String(paymentId));
    }
    try {
      await ensureEventOrganizerCommissionSnapshotForPaidOrder(orderId, {
        accessTokenOverride: collectorAccessToken,
      });
    } catch (err: unknown) {
      console.error("[event-organizer-commission] ensure_failed_already_paid", err);
    }

    // Pedido ya pagado con OTRO pago: suele ser una compra nueva que quedó pegada al pedido viejo (pedido 4645, 11/10/2026).
    // Antes se ignoraba en silencio; ahora se confirma contra MP, se registra y se avisa.
    if (classifyApprovedPaymentOnAlbumOrder(order, paymentId) === "duplicate_payment") {
      const assignedElsewhere = await prisma.order.findFirst({
        where: { mpPaymentId: String(paymentId), id: { not: orderId } },
        select: { id: true },
      });
      if (assignedElsewhere) {
        return {
          ok: true,
          skipped: "payment_assigned_elsewhere",
          orderId,
          paymentId,
          assignedOrderId: assignedElsewhere.id,
        };
      }
      const originalPaymentId = String(order.mpPaymentId);
      let duplicatePay: PaymentInfo | null = null;
      try {
        duplicatePay = await getPaymentById(String(paymentId), {
          accessTokenOverride: collectorAccessToken,
        });
      } catch {
        try {
          duplicatePay = await getPaymentById(String(paymentId), {});
        } catch (err: unknown) {
          console.error("[duplicate-payment] no se pudo leer el pago en Mercado Pago", {
            orderId,
            paymentId,
            originalPaymentId,
            err,
          });
        }
      }
      // Sólo si MP confirma que es un pago aprobado de ESTE pedido (no avisar por un id cualquiera).
      if (
        duplicatePay &&
        duplicatePay.status === "approved" &&
        parseExternalReferenceOrderId(duplicatePay.external_reference) === orderId
      ) {
        await reportDuplicateAlbumOrderPayment({
          orderId,
          albumId: order.albumId,
          photographerUserId: order.album?.userId ?? null,
          originalPaymentId,
          duplicatePayment: duplicatePay,
        });
        return {
          ok: true,
          skipped: "duplicate_payment",
          orderId,
          paymentId,
          originalPaymentId,
        };
      }
    }
    return { ok: true, skipped: "already_paid", orderId, paymentId };
  }

  const previousStatus = order.status;
  if (previousStatus !== "PENDING" && previousStatus !== "FAILED") {
    return { ok: false, orderId, paymentId, error: `order_not_payable:${previousStatus}` };
  }

  let pay: PaymentInfo;
  try {
    pay = await getPaymentById(String(paymentId), {
      accessTokenOverride: collectorAccessToken,
    });
  } catch {
    pay = await getPaymentById(String(paymentId), {});
  }

  if (pay.status !== "approved") {
    return {
      ok: false,
      orderId,
      paymentId,
      error: `payment_not_approved:${pay.status}`,
    };
  }

  const refOrderId = parseExternalReferenceOrderId(pay.external_reference);
  if (refOrderId !== orderId) {
    return {
      ok: false,
      orderId,
      paymentId,
      error: "external_reference_mismatch",
    };
  }

  // CLF internacional (piloto): el pago tiene que ser en la moneda del pedido y por el mismo monto.
  const isIntlOrder = shouldUseIntlFlow(order.currency);
  if (isIntlOrder) {
    const intlCheck = checkIntlPayment(order, pay);
    if (!intlCheck.ok) {
      console.error("[intl] pago que no coincide con el pedido", {
        orderId,
        paymentId,
        reason: intlCheck.reason,
        orderCurrency: order.currency,
        payCurrency: pay.currency_id,
        payAmount: pay.transaction_amount,
      });
      return { ok: false, orderId, paymentId, error: `intl_payment_mismatch:${intlCheck.reason}` };
    }
  }

  const updateData: {
    status: "PAID";
    mpPaymentId: string;
    platformCommissionCents?: number;
    checkoutPaymentSource?: "MERCADO_PAGO";
  } = {
    status: "PAID",
    mpPaymentId: String(paymentId),
  };
  // El comprador cambió de Wompi a Mercado Pago y pagó con Mercado Pago: el pedido queda con el
  // medio que de verdad lo pagó (para los informes).
  if (isIntlOrder && String(order.checkoutPaymentSource) === "WOMPI") {
    updateData.checkoutPaymentSource = "MERCADO_PAGO";
  }

  const hasPrintItems = order.items.some((it) => it.productType === "PRINT");
  const percent = isIntlOrder
    ? 0
    : order.origin === OrderOrigin.PREVENTA_PACK || !hasPrintItems
      ? await resolveClientMarketplaceFeePercent({
          photographerId: order.album?.userId ?? null,
          labId: order.album?.selectedLabId ?? null,
        })
      : await resolvePlatformCommissionPercent({
          photographerId: order.album?.userId ?? null,
          labId: order.album?.selectedLabId ?? null,
        });
  const finalizeFeeFlow =
    order.origin === OrderOrigin.PREVENTA_PACK
      ? ("PREVENTA_PACK" as const)
      : order.origin === OrderOrigin.PACK_REDEMPTION
        ? ("PACK_REDEMPTION" as const)
        : ("ALBUM_ORDER" as const);
  if (!isIntlOrder) scheduleCheckoutFeeShadowCompare({
    site: hasPrintItems
      ? "finalize-album-order.mixed"
      : order.origin === OrderOrigin.PREVENTA_PACK
        ? "finalize-album-order.preventa-pack"
        : "finalize-album-order.album-order",
    legacyFeePercent: percent,
    resolveInput: {
      component: hasPrintItems ? "PRINT" : "DIGITAL",
      flow: finalizeFeeFlow,
      purpose: "ORGANIZER_BASE_EXTRACT",
      photographerId: order.album?.userId ?? null,
      labId: order.album?.selectedLabId ?? null,
      albumId: order.albumId,
      hasPrintItems,
      orderOrigin:
        order.origin === OrderOrigin.PREVENTA_PACK
          ? "PREVENTA_PACK"
          : order.origin === OrderOrigin.PACK_REDEMPTION
            ? "PACK_REDEMPTION"
            : "STANDARD_CHECKOUT",
    },
    orderId: order.id,
    albumId: order.albumId,
    photographerId: order.album?.userId ?? null,
    labId: order.album?.selectedLabId ?? null,
    hasPrintItems,
    hasOrganizer: order.album?.eventId != null,
    totalArsForEstimate: order.totalCents,
  });
  const extensionSurchargeCents = Number(order.extensionSurchargeCents ?? 0);
  const baseTotalCents = Math.max(0, order.totalCents - extensionSurchargeCents);
  const baseCommission = feeFromTotal(baseTotalCents, percent);
  updateData.platformCommissionCents = baseCommission + extensionSurchargeCents;
  if (isIntlOrder) {
    // Comisión en moneda local congelada al crear el pedido (15 %).
    updateData.platformCommissionCents =
      commissionForOrder(order.pricingSnapshot)?.commissionStored ?? Number(order.platformCommissionCents ?? 0);
  }
  const platformFeeCents = Number(updateData.platformCommissionCents ?? 0);

  let preventaPackSnapshotUpdate: Prisma.InputJsonValue | undefined;
  if (order.origin === OrderOrigin.PREVENTA_PACK) {
    // IDPOTENCIA FUERTE: si ya existe snapshot, NO volver a generarlo
    const snapshotExists = order.preventaPackSnapshotJson != null;

    if (!snapshotExists) {
      const packDefId =
        readPackDefinitionIdFromOrderPricingSnapshot(order.pricingSnapshot) ??
        readPackDefinitionIdFromPaymentMetadata(pay.metadata);
      if (packDefId == null) {
        return {
          ok: false,
          orderId,
          paymentId,
          error: "preventa_pack_missing_pack_definition",
        };
      }
      const packRow = await prisma.packDefinition.findFirst({
        where: { id: packDefId, albumId: order.albumId },
        include: {
          album: { select: { includeDigitalWithPrint: true } },
          benefits: {
            orderBy: { sortOrder: "asc" },
            include: {
              template: { select: { name: true } },
              photographerProduct: { select: { name: true } },
            },
          },
        },
      });
      if (!packRow) {
        return {
          ok: false,
          orderId,
          paymentId,
          error: "preventa_pack_not_found",
        };
      }
      const snapshotBase = buildPreventaPackSnapshotV1(packRow, new Date());
      const clientUnitArs = clientTotalFromPhotographerBaseArs(packRow.priceClientArs, percent);
      preventaPackSnapshotUpdate = {
        ...snapshotBase,
        priceClientArs: clientUnitArs,
      } as unknown as Prisma.InputJsonValue;
    }
  }

  await ensureDigitalDelivery(orderId);

  const orderUpdatePayload: Prisma.OrderUpdateInput = { ...updateData };
  if (preventaPackSnapshotUpdate !== undefined) {
    orderUpdatePayload.preventaPackSnapshotJson = preventaPackSnapshotUpdate;
  }

  try {
    await prisma.order.update({
      where: { id: orderId },
      data: orderUpdatePayload,
    });
  } catch (err: unknown) {
    const msg = String((err as Error)?.message ?? err);
    if (
      msg.includes("platformCommissionCents") &&
      (msg.includes("Unknown argument") || msg.includes("Unknown column"))
    ) {
      const fallback: Prisma.OrderUpdateInput = {
        status: "PAID",
        mpPaymentId: String(paymentId),
      };
      if (preventaPackSnapshotUpdate !== undefined) {
        fallback.preventaPackSnapshotJson = preventaPackSnapshotUpdate;
      }
      await prisma.order.update({
        where: { id: orderId },
        data: fallback,
      });
    } else {
      throw err;
    }
  }

  if (order.origin === OrderOrigin.PREVENTA_PACK && order.preCompraPaymentRef) {
    const rawRef = String(order.preCompraPaymentRef).trim();
    const pcoId = parseInt(rawRef, 10);
    if (Number.isFinite(pcoId) && pcoId > 0) {
      await prisma.preCompraOrder.updateMany({
        where: {
          id: pcoId,
          albumId: order.albumId,
          status: "CREATED",
        },
        data: { status: "PAID_HELD" },
      });
    }
  }

  if (order.origin === OrderOrigin.PREVENTA_PACK) {
    // El comprobante al comprador no puede depender de que el token se genere:
    // si falla, el email sale igual explicando cómo recuperar el acceso.
    let packAccessUrl: string | null = null;
    try {
      const tokenData =
        (await ensurePackAccessTokenForOrder(orderId)) ??
        (await createPackAccessTokenForOrder(orderId, { revokeExisting: false }));
      if (tokenData?.token) {
        const appUrl =
          process.env.APP_URL ||
          (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "https://compramelafoto.com");
        packAccessUrl = `${appUrl}/cliente/pack/${tokenData.token}`;
      } else {
        console.error("pack-access-token no generado; se envía comprobante sin link", { orderId });
      }
    } catch (err) {
      console.error("pack-access-token create failed", { orderId, err });
    }
    try {
      await queuePreventaPackAccessEmail(orderId, packAccessUrl);
    } catch (err) {
      console.error("preventa-pack-access-email: no se pudo encolar", { orderId, err });
    }
  }

  const targetAlbumId = order.albumId;
  await registerAuditEvent({
    targetOrderType: "ALBUM_ORDER",
    targetOrderId: orderId,
    targetAlbumId,
    eventType: "PAYMENT_APPROVED",
  });
  if (previousStatus === "FAILED") {
    await registerAuditEvent({
      targetOrderType: "ALBUM_ORDER",
      targetOrderId: orderId,
      targetAlbumId,
      eventType: "MP_RECONCILIATION_ALBUM_FAILED_RECOVERED",
      metadata: {
        mpPaymentId: String(paymentId),
        previousStatus,
        message: "Pedido FAILED recuperado tras pago approved en Mercado Pago",
      },
    });
  }
  await registerAuditEvent({
    targetOrderType: "ALBUM_ORDER",
    targetOrderId: orderId,
    targetAlbumId,
    eventType: "CUSTOMER_DATA_RELEASED",
  });
  await registerAuditEvent({
    targetOrderType: "ALBUM_ORDER",
    targetOrderId: orderId,
    targetAlbumId,
    eventType: "ORDER_ITEMS_RELEASED",
  });

  if (isIntlOrder) {
    // Descuento de la comisión en dólares. Si falla, el pedido igual queda pagado y entregado:
    // se registra para que un administrador lo cargue a mano.
    try {
      await applyIntlCommission(orderId);
    } catch (err: unknown) {
      console.error("[intl] no se pudo descontar la comisión del saldo", { orderId, err });
    }
    await rewardIntlReferrer(orderId, String(paymentId));
  }

  // Ventas en pesos: referidos de siempre. Las internacionales pagan el premio arriba
  // (rewardIntlReferrer); las comisiones de organizador no aplican afuera.
  if (order.album?.userId && !isIntlOrder) {
    await createReferralEarningsForPaidSale({
      saleRef: `ALBUM_ORDER:${orderId}`,
      orderType: "ALBUM_ORDER",
      orderId,
      paymentId: String(paymentId),
      photographerUserId: order.album.userId,
      eventId: order.album?.eventId ?? null,
      grossPlatformFeeCents: platformFeeCents,
      referralFeeDiscountCents: order.referralFeeDiscountCents,
    });
  }

  const referralFeeDiscountCentsAlbum = Number(order.referralFeeDiscountCents ?? 0);
  if (referralFeeDiscountCentsAlbum > 0 && order.album?.userId && !isIntlOrder) {
    await consumeReferralEarningsForDiscount(
      order.album.userId,
      referralFeeDiscountCentsAlbum,
      orderId,
      "ALBUM_ORDER"
    );
  }

  if (!isIntlOrder) try {
    await createOrganizerCommissionForPaidOrder({
      orderId,
      paymentId: String(paymentId),
    });
  } catch (err: unknown) {
    console.error("Error creando comisión SCHOOL_ORGANIZER:", err);
  }

  if (!isIntlOrder) try {
    const paymentApprovedAt = pay.date_approved ? new Date(pay.date_approved) : new Date();
    await ensureEventOrganizerCommissionSnapshotForPaidOrder(orderId, {
      paymentApprovedAt,
      accessTokenOverride: collectorAccessToken,
    });
  } catch (err: unknown) {
    console.error("[event-organizer-commission] ensure_failed", err);
  }

  await runAlbumOrderPaidSideEffects({
    orderId,
    origin: order.origin,
    items: order.items ?? [],
    paymentRef: String(paymentId),
  });

  // Packs con diseño: se arma con las fotos elegidas y queda para que el fotógrafo lo revise.
  try {
    await ensureAlbumPackDesignsForPaidOrder(orderId);
  } catch (err: unknown) {
    console.error("[design_v2] armado de diseños del pedido falló", { orderId, err });
  }

  // Compra directa con librito: el diseño se arma con las fotos de la tapa y la contratapa.
  try {
    await ensureProductDesignsForPaidOrder(orderId);
  } catch (err: unknown) {
    console.error("[compra-directa] armado del librito del pedido falló", { orderId, err });
  }

  try {
    await prisma.webhookEvent.create({
      data: {
        paymentId: String(paymentId),
        status: "approved",
        orderId,
        orderType: "ALBUM_ORDER",
        externalRef: pay.external_reference ?? undefined,
      },
    });
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code !== "P2002") throw err;
  }

  return { ok: true, applied: true, orderId, paymentId };
}

/** Premio a quien recomendó al fotógrafo (venta internacional). Nunca frena el cierre del pago. */
async function rewardIntlReferrer(orderId: number, paymentId: string | null): Promise<void> {
  try {
    const res = await applyIntlReferralReward({ orderId, paymentId: paymentId ?? "" });
    if (res.status === "CREATED_USD" || res.status === "CREATED_ARS") {
      console.info("[intl-referral] premio acreditado", { orderId, ...res });
    }
  } catch (err: unknown) {
    console.error("[intl-referral] no se pudo acreditar el premio por recomendar", { orderId, err });
  }
}
