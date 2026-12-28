import { prisma } from "@/lib/prisma";
import { normalizeEmail } from "@/lib/order-claims";
import { getAppConfig } from "@/lib/services/settingsService";
import { resolveDownloadLinkDays } from "@/lib/digital-download/download-link-policy";
import { buildClientAlbumOrderRows } from "@/lib/client-panel/album-orders";

type PanelUser = { id: number; email?: string | null; emailVerifiedAt?: Date | null };

/**
 * Pedidos de álbum de quien tiene la sesión abierta. Los hechos sólo con el correo (sin cuenta)
 * se muestran recién cuando lo verificó: si no, cualquiera vería compras ajenas creando una
 * cuenta con ese correo.
 */
export async function loadClientAlbumOrders(user: PanelUser) {
  // El correo se compara sin mayúsculas: hay compras guardadas con mayúsculas.
  const emailMatch = user.email
    ? { equals: normalizeEmail(user.email), mode: "insensitive" as const }
    : null;

  const [orders, purchasesAwaitingVerification, config] = await Promise.all([
    prisma.order.findMany({
      where: {
        OR: [
          { buyerUserId: user.id },
          ...(user.emailVerifiedAt && emailMatch
            ? [{ buyerUserId: null, buyerEmail: emailMatch }]
            : []),
        ],
      },
      include: {
        items: { select: { photoId: true, productType: true, quantity: true } },
        addedPhotos: { where: { removedByClientAt: null }, select: { photoId: true } },
        growingPackFace: { select: { albumPackId: true } },
        album: {
          select: {
            id: true,
            title: true,
            publicSlug: true,
            deletedAt: true,
            user: { select: { name: true, email: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    !user.emailVerifiedAt && emailMatch
      ? prisma.order.count({
          where: { buyerUserId: null, buyerEmail: emailMatch, status: "PAID" },
        })
      : Promise.resolve(0),
    getAppConfig(),
  ]);

  const paidIds = orders.filter((o) => o.status === "PAID").map((o) => o.id);
  const tokens =
    paidIds.length > 0
      ? await prisma.orderDownloadToken.findMany({
          where: { orderId: { in: paidIds }, type: "CLIENT_DIGITAL", photoId: null },
          orderBy: { createdAt: "desc" },
          select: { orderId: true, expiresAt: true },
        })
      : [];
  const expiresAtByOrderId = new Map<number, Date>();
  for (const token of tokens) {
    if (token.orderId == null || expiresAtByOrderId.has(token.orderId)) continue;
    expiresAtByOrderId.set(token.orderId, token.expiresAt);
  }

  return {
    orders,
    purchasesAwaitingVerification,
    rows: buildClientAlbumOrderRows(orders, {
      expiresAtByOrderId,
      downloadDays: resolveDownloadLinkDays(config),
    }),
  };
}
