import { prisma } from "@/lib/prisma";
import {
  resolveEventPaymentCollectorFromData,
  type ResolvedEventPaymentCollector,
} from "@/lib/events/resolve-event-payment-collector";
import { resolveUserMpAccessTokenDualRead } from "@/lib/mercadopago/financial-identity-dual-read";
import { shouldUseIntlFlow } from "@/lib/international/intl-order";
import { resolveIntlCollectorToken } from "@/lib/international/intl-collector-token";

export type { ResolvedEventPaymentCollector };

/** CLF-ORGANIZER-AS-COLLECTOR-100 — resuelve cobrador MP para un evento + fotógrafo del álbum. */
export async function resolveEventPaymentCollector(params: {
  eventId: number | null | undefined;
  photographerUserId: number | null;
}): Promise<ResolvedEventPaymentCollector> {
  return resolveAlbumOrderMercadoPagoCredentials(params);
}

export async function resolveAlbumOrderMercadoPagoCredentials(params: {
  photographerUserId: number | null;
  eventId: number | null | undefined;
}): Promise<ResolvedEventPaymentCollector> {
  const event =
    params.eventId != null
      ? await prisma.event.findUnique({
          where: { id: params.eventId },
          select: {
            id: true,
            creatorId: true,
            organizerCommissionEnabled: true,
            organizerCommissionPercentage: true,
          },
        })
      : null;

  let photographerMpAccessToken: string | null | undefined;
  if (params.photographerUserId != null) {
    const photographer = await resolveUserMpAccessTokenDualRead(
      params.photographerUserId,
    );
    photographerMpAccessToken = photographer.accessToken;
  }

  let organizerMpAccessToken: string | null | undefined;
  let organizerMpUserId: string | null | undefined;
  if (event != null) {
    const organizer = await resolveUserMpAccessTokenDualRead(event.creatorId);
    organizerMpAccessToken = organizer.accessToken;
    organizerMpUserId = organizer.mpUserId;
  }

  return resolveEventPaymentCollectorFromData({
    event,
    photographerUserId: params.photographerUserId,
    photographerMpAccessToken,
    organizerMpAccessToken,
    organizerMpUserId,
  });
}

/** Token del cobrador MP para un pedido de álbum (webhook, confirm, finalize). */
export async function resolveAlbumOrderMpAccessTokenByOrderId(
  orderId: number
): Promise<string | undefined> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      currency: true,
      album: { select: { userId: true, eventId: true } },
    },
  });
  if (!order?.album) return undefined;

  // CLF internacional: el pago se hizo con la aplicación propia de Mercado Pago del fotógrafo,
  // así que solo esa clave puede leerlo.
  if (shouldUseIntlFlow(order.currency)) {
    return (await resolveIntlCollectorToken(order.album.userId)) ?? undefined;
  }

  const creds = await resolveAlbumOrderMercadoPagoCredentials({
    photographerUserId: order.album.userId,
    eventId: order.album.eventId,
  });
  return creds.ok ? creds.accessToken : undefined;
}

/**
 * Pedido en otra moneda (CLF internacional): la clave propia del fotógrafo con la que se cobró.
 * Para pedidos en pesos devuelve `{ intl: false }` y cada proceso sigue con su clave de siempre.
 */
export async function intlAlbumOrderAccessToken(
  orderId: number
): Promise<{ intl: false } | { intl: true; token: string | undefined }> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { currency: true, album: { select: { userId: true } } },
  });
  if (!order || !shouldUseIntlFlow(order.currency)) return { intl: false };
  return { intl: true, token: (await resolveIntlCollectorToken(order.album?.userId ?? null)) ?? undefined };
}
