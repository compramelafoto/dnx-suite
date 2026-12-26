import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { Role } from "@prisma/client";
import { excludeTestOrderWhere } from "@/lib/reporting/exclude-test-rows";
import { standalonePrintOrderWhere } from "@/lib/reporting/print-order-album-copies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { error, user } = await requireAuth([Role.ADMIN]);
    if (error || !user) {
      return NextResponse.json(
        { error: error || "No autorizado. Se requiere rol ADMIN." },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(req.url);
    const fromDate = searchParams.get("fromDate");
    const toDate = searchParams.get("toDate");

    const printWhere: any = { paymentStatus: "PAID" };
    // Solo pesos: las ventas internacionales (CLF piloto) guardan montos en otra moneda.
    const orderWhere: any = { ...excludeTestOrderWhere, status: "PAID", currency: "ARS" };

    if (fromDate || toDate) {
      const dateFilter: any = {};
      if (fromDate) dateFilter.gte = new Date(fromDate);
      if (toDate) dateFilter.lte = new Date(toDate);
      printWhere.createdAt = dateFilter;
      orderWhere.createdAt = dateFilter;
    }

    // Sin las copias de pedidos de álbum: su venta y su comisión ya están en Order.
    const standalonePrintWhere = { ...printWhere, ...(await standalonePrintOrderWhere(prisma)) };

    // PrintOrder (impresiones) + Order (álbumes): todas las ventas
    const [printSales, printPlatform, printLab, printPhotographer, printCount, orderSales, orderPlatform, orderCount] =
      await Promise.all([
        prisma.printOrder.aggregate({ where: standalonePrintWhere, _sum: { total: true } }),
        prisma.printOrder.aggregate({ where: standalonePrintWhere, _sum: { platformCommission: true } }),
        prisma.printOrder.aggregate({ where: printWhere, _sum: { labCommission: true } }),
        prisma.printOrder.aggregate({ where: printWhere, _sum: { photographerCommission: true } }),
        prisma.printOrder.count({ where: standalonePrintWhere }),
        prisma.order.aggregate({ where: orderWhere, _sum: { totalCents: true } }),
        prisma.order.aggregate({ where: orderWhere, _sum: { platformCommissionCents: true } }),
        prisma.order.count({ where: orderWhere }),
      ]);

    const salesTotal = (printSales._sum.total ?? 0) + (orderSales._sum.totalCents ?? 0);
    const platformCommission =
      (printPlatform._sum.platformCommission ?? 0) + (orderPlatform._sum.platformCommissionCents ?? 0);
    const labCommission = printLab._sum.labCommission ?? 0;
    const photographerCommission = printPhotographer._sum.photographerCommission ?? 0;
    const ordersCount = printCount + orderCount;

    return NextResponse.json({
      salesTotal,
      platformCommission,
      labCommission,
      photographerCommission,
      ordersCount,
      netPlatform: platformCommission,
    });
  } catch (err: any) {
    console.error("GET /api/admin/finance/summary ERROR >>>", err);
    return NextResponse.json(
      { error: "Error obteniendo resumen financiero", detail: String(err?.message ?? err) },
      { status: 500 }
    );
  }
}
