import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { Role } from "@/lib/prisma";
import { prisma } from "@/lib/prisma";
import { loadClientAlbumOrders } from "@/lib/client-panel/load-album-orders";
import { mirroredAlbumOrderIds } from "@/lib/client-panel/album-orders";
import { buildClientPreventaPackRows } from "@/lib/preventa-canjeable/client-panel-packs";

export type ClientDigitalDownloadOrder = {
  orderId: number;
  orderCreatedAt: string;
  albumId: number;
  albumTitle: string;
  albumSlug: string | null;
  photographerName: string | null;
  digitalPhotoCount: number;
  expiresAt: string;
  expiresAtLabel: string;
  availabilityStatus: "available" | "expiring_soon" | "expired";
  daysRemaining: number;
  downloadCenterRolloutActive: boolean;
};

/**
 * GET /api/cliente/dashboard
 *
 * Devuelve estadísticas del dashboard del cliente
 */
export async function GET(req: NextRequest) {
  try {
    const { error, user } = await requireAuth([Role.CUSTOMER]);

    if (error || !user) {
      return NextResponse.json(
        { error: error || "No autorizado" },
        { status: 401 }
      );
    }

    // Obtener pedidos del cliente
    const orders = await prisma.printOrder.findMany({
      where: {
        clientId: user.id,
      },
      include: {
        items: true,
        lab: {
          select: {
            id: true,
            name: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    // Pedidos de álbum: compras, canjes y packs de preventa.
    const {
      orders: digitalOrders,
      rows: albumOrderRows,
      purchasesAwaitingVerification,
    } = await loadClientAlbumOrders(user);

    // 1 tarjeta = 1 pedido pagado con al menos una foto digital (comprada o de regalo)
    const digitalDownloads = albumOrderRows.flatMap((row): ClientDigitalDownloadOrder[] => {
      if (!row.download) return [];
      return [
        {
          orderId: row.orderId,
          orderCreatedAt: row.orderCreatedAt,
          albumId: row.albumId,
          albumTitle: row.albumTitle,
          albumSlug: digitalOrders.find((o) => o.id === row.orderId)?.album.publicSlug ?? null,
          photographerName: row.photographerName,
          digitalPhotoCount: row.digitalCount,
          expiresAt: row.download.expiresAt,
          expiresAtLabel: row.download.expiresAtLabel,
          availabilityStatus: row.download.status,
          daysRemaining: row.download.daysRemaining,
          downloadCenterRolloutActive: row.download.downloadCenter,
        },
      ];
    });
    const mirrored = mirroredAlbumOrderIds(orders);

    // Calcular estadísticas
    const totalOrders = orders.length + digitalOrders.length;
    const totalSpent = orders.reduce((sum, o) => sum + o.total, 0) +
      digitalOrders.reduce((sum, o) => sum + o.totalCents, 0);

    // Pedidos por estado
    const ordersByStatus = {
      PAID: orders.filter((o) => o.paymentStatus === "PAID").length,
      IN_PRODUCTION: orders.filter((o) => o.status === "IN_PRODUCTION").length,
      READY: orders.filter((o) => o.status === "READY" || o.status === "READY_TO_PICKUP").length,
      DELIVERED: orders.filter((o) => o.status === "DELIVERED").length,
    };

    // Preparar álbumes visitados (últimos álbumes donde compró)
    const visitedAlbums = digitalOrders
      .map((order) => ({
        id: order.album.id,
        title: order.album.title,
        slug: order.album.publicSlug,
        lastVisit: order.createdAt,
        purchasesCount: 1,
      }))
      .reduce((acc, album) => {
        const existing = acc.find((a) => a.id === album.id);
        if (existing) {
          existing.purchasesCount++;
          if (new Date(album.lastVisit) > new Date(existing.lastVisit)) {
            existing.lastVisit = album.lastVisit;
          }
        } else {
          acc.push(album);
        }
        return acc;
      }, [] as Array<{ id: number; title: string; slug: string; lastVisit: Date; purchasesCount: number }>)
      .sort((a, b) => new Date(b.lastVisit).getTime() - new Date(a.lastVisit).getTime())
      .slice(0, 10);

    const me = await prisma.user.findUnique({
      where: { id: user.id },
      select: { marketingOptIn: true },
    });

    return NextResponse.json({
      marketingOptIn: me?.marketingOptIn ?? false,
      stats: {
        totalOrders,
        totalSpent,
        ordersByStatus,
      },
      orders: orders.map((o) => ({
        id: o.id,
        labName: o.lab?.name ?? "Fotógrafo",
        total: o.total,
        status: o.status,
        paymentStatus: o.paymentStatus,
        createdAt: o.createdAt,
        itemsCount: o.items.length,
      })),
      digitalDownloads,
      albumOrders: albumOrderRows.filter((r) => !mirrored.has(r.orderId) || r.digitalCount > 0),
      preventaPacks: buildClientPreventaPackRows(digitalOrders),
      purchasesAwaitingVerification,
      visitedAlbums,
    });
  } catch (error: any) {
    console.error("Error obteniendo dashboard cliente:", error);
    return NextResponse.json(
      { error: "Error obteniendo datos del dashboard", detail: error.message },
      { status: 500 }
    );
  }
}
