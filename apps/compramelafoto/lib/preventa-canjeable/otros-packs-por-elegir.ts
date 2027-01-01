import { OrderOrigin, OrderStatus, prisma } from "@/lib/prisma";
import { parsePreCompraOrderIdFromPaymentRef } from "@/lib/preventa-canjeable/preventa-redeem-url";
import { familiaPuedeElegir } from "@/lib/schools/quien-elige-las-fotos";
import { cargarRegla } from "@/lib/schools/quien-elige-las-fotos-server";
import { otrosPacksDeLaFamilia, type OtroPackPorElegir } from "./otros-packs-por-elegir-reglas";

const CAMPOS = {
  id: true,
  albumId: true,
  buyerEmail: true,
  buyerPhone: true,
  origin: true,
  status: true,
  isTest: true,
  redemptionOrderId: true,
  preventaPackSnapshotJson: true,
  preCompraPaymentRef: true,
} as const;

/**
 * Las otras compras de la misma familia, en el mismo álbum, que todavía no eligieron sus fotos.
 * Sólo servidor. Es una ayuda al costado del canje: ante un error devuelve una lista vacía.
 */
export async function cargarOtrosPacksPorElegir(orderId: number): Promise<OtroPackPorElegir[]> {
  try {
    const actual = await prisma.order.findUnique({
      where: { id: orderId },
      select: { ...CAMPOS, album: { select: { deletedAt: true, isHidden: true } } },
    });
    if (!actual?.buyerEmail || actual.albumId == null) return [];
    if (!actual.album || actual.album.deletedAt || actual.album.isHidden) return [];

    const candidatos = await prisma.order.findMany({
      where: {
        id: { not: actual.id },
        albumId: actual.albumId,
        buyerEmail: { equals: actual.buyerEmail.trim(), mode: "insensitive" },
        origin: OrderOrigin.PREVENTA_PACK,
        status: OrderStatus.PAID,
        isTest: false,
        redemptionOrderId: null,
      },
      select: CAMPOS,
      take: 50,
    });
    const otros = otrosPacksDeLaFamilia(actual, candidatos);
    if (otros.length === 0) return [];
    // Si en esta preventa elige el fotógrafo, la familia no tiene nada más que hacer.
    if (!familiaPuedeElegir(await cargarRegla(actual.albumId))) return [];

    const preCompraDe = new Map(
      candidatos.map((c) => [c.id, parsePreCompraOrderIdFromPaymentRef(c.preCompraPaymentRef)] as const)
    );
    const preCompraIds = otros.flatMap((o) => preCompraDe.get(o.orderId) ?? []);
    const alumnos = new Map(
      (preCompraIds.length > 0
        ? await prisma.preCompraOrder.findMany({
            where: { id: { in: preCompraIds } },
            select: { id: true, studentFirstName: true, studentLastName: true },
          })
        : []
      ).map((p) => [p.id, [p.studentFirstName, p.studentLastName].filter(Boolean).join(" ").trim() || null] as const)
    );
    return otros.map((o) => ({ ...o, alumno: alumnos.get(preCompraDe.get(o.orderId) ?? -1) ?? null }));
  } catch (err) {
    console.error("[canje] no se pudieron leer los otros packs de la familia", { orderId, err: String(err) });
    return [];
  }
}
