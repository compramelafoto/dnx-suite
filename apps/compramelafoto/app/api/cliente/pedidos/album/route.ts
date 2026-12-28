import { NextResponse } from "next/server";
import { prisma, Role } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { loadClientAlbumOrders } from "@/lib/client-panel/load-album-orders";
import { mirroredAlbumOrderIds } from "@/lib/client-panel/album-orders";
import { buildClientPreventaPackRows } from "@/lib/preventa-canjeable/client-panel-packs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/cliente/pedidos/album
 *
 * Compras de álbumes, canjes y packs de preventa sin canjear para «Mis pedidos». Va aparte de
 * /api/cliente/pedidos porque soporte usa esos números como pedidos de impresión.
 */
export async function GET() {
  try {
    const { error, user } = await requireAuth([Role.CUSTOMER]);
    if (error || !user) {
      return NextResponse.json({ error: error || "No autorizado" }, { status: 401 });
    }

    const [{ orders, rows, purchasesAwaitingVerification }, mirrors] = await Promise.all([
      loadClientAlbumOrders(user),
      // El mismo alcance que /api/cliente/pedidos: sólo se omite lo que esa lista ya muestra.
      prisma.printOrder.findMany({
        where: { OR: [{ clientId: user.id }, { customerEmail: user.email }] },
        orderBy: { createdAt: "desc" },
        take: 200,
        select: { tags: true },
      }),
    ]);
    const mirrored = mirroredAlbumOrderIds(mirrors);

    return NextResponse.json({
      // Un pedido con digitales se muestra igual: desde el espejo no se pueden descargar.
      albumOrders: rows.filter((r) => !mirrored.has(r.orderId) || r.digitalCount > 0),
      // El pack ya canjeado se ve por su canje.
      preventaPacks: buildClientPreventaPackRows(orders).filter((p) => !p.redeemed),
      purchasesAwaitingVerification,
    });
  } catch (err) {
    console.error("GET /api/cliente/pedidos/album ERROR >>>", err);
    return NextResponse.json({ error: "Error obteniendo pedidos" }, { status: 500 });
  }
}
