import {
  CheckoutPaymentSource,
  OrderOrigin,
  type OrderStatus,
} from "@/lib/prisma";
import { prisma } from "@/lib/prisma";
import { leerMarcaGrupo } from "@/lib/split-1n-carrito-evento/marca";
import { bloqueaCheckoutPro } from "@/lib/split-1n-piloto/snapshot";
import type { AuthUser } from "@/lib/auth";
import { normalizeEmail } from "@/lib/order-claims";
import { ensureAlbumOrderMpPreference } from "@/lib/mercadopago/album-order-mp-preference";
import { shouldUseIntlFlow, type IntlPaymentOption } from "@/lib/international/intl-order";
import { intlPaymentOptionsForPhotographer } from "@/lib/international/intl-order-service";
import {
  autoSwitchIntlPaymentProviderIfUnavailable,
  switchIntlPaymentProvider,
  WOMPI_RETRY_BLOCKED_MESSAGE,
} from "@/lib/international/intl-wompi-checkout";

const SUPPORTED_ORIGINS: OrderOrigin[] = [
  OrderOrigin.STANDARD_CHECKOUT,
  OrderOrigin.PREVENTA_PACK,
];

export type AlbumOrderFailureContext = {
  orderId: number;
  orderType: "ALBUM_ORDER";
  total: number;
  albumTitle: string | null;
  albumSlug: string | null;
  orderStatus: OrderStatus;
  canRetry: boolean;
  backUrl: string;
  isPreventaPack: boolean;
  /** Moneda del pedido (ARS o, en CLF internacional, la del álbum). */
  currency: string;
  /** CLF internacional: medios con los que puede reintentar (Wompi primero). Con más de uno, elige. */
  intlPaymentOptions?: IntlPaymentOption[];
};

export function isAlbumOrderRecoveryScope(orderType: string | null | undefined): boolean {
  return (orderType || "").trim().toUpperCase() === "ALBUM_ORDER";
}

export function buyerCanAccessAlbumOrder(
  order: { buyerUserId: number | null; buyerEmail: string },
  authUser: AuthUser | null,
  buyerEmailInput?: string | null
): boolean {
  if (authUser) {
    if (order.buyerUserId != null && order.buyerUserId === authUser.id) {
      return true;
    }
    const userEmailNorm = authUser.email ? normalizeEmail(authUser.email) : "";
    const orderEmailNorm = order.buyerEmail ? normalizeEmail(order.buyerEmail) : "";
    if (
      order.buyerUserId == null &&
      authUser.emailVerifiedAt &&
      userEmailNorm &&
      userEmailNorm === orderEmailNorm
    ) {
      return true;
    }
  }

  const provided = buyerEmailInput ? normalizeEmail(buyerEmailInput) : "";
  const orderEmailNorm = order.buyerEmail ? normalizeEmail(order.buyerEmail) : "";
  if (provided && orderEmailNorm && provided === orderEmailNorm) {
    return true;
  }

  return false;
}

export function buildAlbumOrderFailureBackUrl(
  origin: OrderOrigin,
  publicSlug: string | null | undefined
): string {
  const slug = (publicSlug || "").trim();
  if (!slug) {
    return "/";
  }
  if (origin === OrderOrigin.PREVENTA_PACK) {
    return `/album/${slug}/preventa`;
  }
  return `/a/${slug}`;
}

export function albumOrderCanRetryPayment(order: {
  status: OrderStatus;
  isTest: boolean;
  checkoutPaymentSource: CheckoutPaymentSource;
  origin: OrderOrigin;
  /** Si viene y es de un carrito de evento (Split 1:N), el pedido se paga sólo con su grupo. */
  pricingSnapshot?: unknown;
}): boolean {
  if (order.isTest) return false;
  if (order.pricingSnapshot !== undefined && leerMarcaGrupo(order.pricingSnapshot)) return false;
  // Piloto Split 1:N: se reintenta desde /pagar, que ofrece el plan B sin riesgo de doble cobro.
  if (order.pricingSnapshot !== undefined && bloqueaCheckoutPro(order.pricingSnapshot)) return false;
  // Wompi (Colombia) también se reintenta: cada ida a pagar abre un intento nuevo, con freno de 30 min.
  if (
    order.checkoutPaymentSource !== CheckoutPaymentSource.MERCADO_PAGO &&
    String(order.checkoutPaymentSource) !== "WOMPI"
  ) {
    return false;
  }
  if (!SUPPORTED_ORIGINS.includes(order.origin)) return false;
  return order.status === "PENDING" || order.status === "FAILED";
}

type LoadedAlbumOrder = {
  id: number;
  status: OrderStatus;
  totalCents: number;
  isTest: boolean;
  checkoutPaymentSource: CheckoutPaymentSource;
  origin: OrderOrigin;
  buyerEmail: string;
  buyerUserId: number | null;
  album: { title: string | null; publicSlug: string; userId: number } | null;
  pricingSnapshot: unknown;
  currency: string;
};

async function loadAlbumOrderForRecovery(orderId: number): Promise<LoadedAlbumOrder | null> {
  return prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      status: true,
      totalCents: true,
      isTest: true,
      checkoutPaymentSource: true,
      origin: true,
      buyerEmail: true,
      buyerUserId: true,
      pricingSnapshot: true,
      currency: true,
      album: {
        select: {
          title: true,
          publicSlug: true,
          userId: true,
        },
      },
    },
  });
}

export async function getAlbumOrderFailureContext(
  orderId: number,
  authUser: AuthUser | null,
  buyerEmailInput?: string | null
): Promise<
  | { ok: true; context: AlbumOrderFailureContext }
  | { ok: false; httpStatus: number; error: string; code?: string; retryRequiresEmail?: boolean }
> {
  const order = await loadAlbumOrderForRecovery(orderId);
  if (!order) {
    return { ok: false, httpStatus: 404, error: "Pedido no encontrado" };
  }

  if (!SUPPORTED_ORIGINS.includes(order.origin)) {
    return {
      ok: false,
      httpStatus: 400,
      error: "Este tipo de pedido no admite recuperación desde esta pantalla.",
      code: "UNSUPPORTED_ORDER",
    };
  }

  if (!buyerCanAccessAlbumOrder(order, authUser, buyerEmailInput)) {
    return {
      ok: false,
      httpStatus: 403,
      error: "No pudimos verificar que este pedido sea tuyo.",
      code: "FORBIDDEN",
      retryRequiresEmail: true,
    };
  }

  const backUrl = buildAlbumOrderFailureBackUrl(order.origin, order.album?.publicSlug);
  const canRetry = albumOrderCanRetryPayment(order);
  const intlPaymentOptions =
    canRetry && order.album && shouldUseIntlFlow(order.currency)
      ? await intlPaymentOptionsForPhotographer(order.album.userId, order.currency)
      : undefined;

  return {
    ok: true,
    context: {
      orderId: order.id,
      orderType: "ALBUM_ORDER",
      total: order.totalCents,
      albumTitle: order.album?.title ?? null,
      albumSlug: order.album?.publicSlug ?? null,
      orderStatus: order.status,
      canRetry,
      backUrl,
      isPreventaPack: order.origin === OrderOrigin.PREVENTA_PACK,
      currency: order.currency,
      ...(intlPaymentOptions ? { intlPaymentOptions } : {}),
    },
  };
}

export async function retryAlbumOrderPayment(
  orderId: number,
  authUser: AuthUser | null,
  buyerEmailInput?: string | null,
  options?: {
    forceRegenerate?: boolean;
    /** CLF internacional: medio con el que el comprador quiere reintentar ("WOMPI_OWN" | "MERCADOPAGO_OWN"). */
    provider?: string | null;
  }
): Promise<
  | { ok: true; initPoint: string; reused: boolean }
  | { ok: false; httpStatus: number; error: string; code?: string; retryRequiresEmail?: boolean }
> {
  const order = await loadAlbumOrderForRecovery(orderId);
  if (!order) {
    return { ok: false, httpStatus: 404, error: "Pedido no encontrado" };
  }

  if (!SUPPORTED_ORIGINS.includes(order.origin)) {
    return {
      ok: false,
      httpStatus: 400,
      error: "Este tipo de pedido no admite reintento de pago.",
      code: "UNSUPPORTED_ORDER",
    };
  }

  if (!buyerCanAccessAlbumOrder(order, authUser, buyerEmailInput)) {
    return {
      ok: false,
      httpStatus: 403,
      error: "No pudimos verificar que este pedido sea tuyo.",
      code: "FORBIDDEN",
      retryRequiresEmail: true,
    };
  }

  if (!albumOrderCanRetryPayment(order)) {
    const code =
      order.status === "PAID"
        ? "ALREADY_PAID"
        : order.isTest
          ? "SIMULATED_ORDER"
          : "NOT_RETRYABLE";
    return {
      ok: false,
      httpStatus: 409,
      error:
        order.status === "PAID"
          ? "Este pedido ya fue pagado."
          : "Este pedido no admite reintento de pago.",
      code,
    };
  }

  // Reintentar con otro medio (Wompi o Mercado Pago): se cambia el medio del pedido antes de armar el pago.
  if (options?.provider && shouldUseIntlFlow(order.currency)) {
    const provider = options.provider;
    if (provider !== "WOMPI_OWN" && provider !== "MERCADOPAGO_OWN") {
      return { ok: false, httpStatus: 400, error: "Elige cómo quieres pagar.", code: "NOT_AVAILABLE" };
    }
    const switched = await switchIntlPaymentProvider(orderId, provider);
    if (!switched.ok) {
      if (switched.code === "WOMPI_RETRY_BLOCKED") {
        return { ok: false, httpStatus: 409, error: WOMPI_RETRY_BLOCKED_MESSAGE, code: switched.code };
      }
      if (switched.code === "ALREADY_PAID") {
        return { ok: false, httpStatus: 409, error: "Este pedido ya fue pagado.", code: switched.code };
      }
      return {
        ok: false,
        httpStatus: 400,
        error: "Ese medio de pago ya no está disponible. Elige otro.",
        code: switched.code,
      };
    }
  }

  // Reintento sin elegir medio en un pedido internacional: si su medio ya no está disponible
  // (p. ej. el fotógrafo desconectó Wompi) y queda uno solo, se pasa a ese en vez de «venta pausada».
  if (!options?.provider && shouldUseIntlFlow(order.currency)) {
    await autoSwitchIntlPaymentProviderIfUnavailable(orderId);
  }

  const pref = await ensureAlbumOrderMpPreference(orderId, {
    forceRegenerate: options?.forceRegenerate,
  });

  if (!pref.ok) {
    return {
      ok: false,
      httpStatus: pref.httpStatus,
      error: pref.error,
      code: pref.code,
    };
  }

  return { ok: true, initPoint: pref.initPoint, reused: pref.reused };
}
