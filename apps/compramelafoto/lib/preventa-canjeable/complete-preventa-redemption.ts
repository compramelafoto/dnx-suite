/**
 * Lo que pasa después de canjear un pack de preventa, igual que al cerrar un canje externo
 * (`lib/canje-externo/complete-prepaid-order`): comprobante a la familia, aviso al fotógrafo
 * de que tiene un pedido para entregar y link directo a las descargas si hay digitales.
 *
 * Antes el canje sólo preparaba la entrega digital: el fotógrafo no se enteraba de que tenía
 * impresas para entregar y la familia terminaba en una pantalla sin link.
 */

import { prisma } from "@/lib/prisma";
import { runAlbumOrderPaidSideEffects } from "@/lib/mercadopago/finalize-album-order-mp-approved";
import { getOrderDownloadCenterAccessToken } from "@/lib/digital-download/load-download-center";
import { resolveClientDigitalDownloadLinks } from "@/lib/digital-download/download-center-rollout";

export async function completePreventaRedemption(
  redemptionOrderId: number,
  packOrderId: number,
  baseUrl: string
): Promise<{ downloadUrl: string | null }> {
  const order = await prisma.order.findUnique({
    where: { id: redemptionOrderId },
    select: {
      origin: true,
      createdAt: true,
      isTest: true,
      items: { select: { productType: true } },
      // Fotos de regalo del canje (p. ej. «con cualquier impresa, todas las fotos donde aparece»).
      _count: { select: { addedPhotos: true } },
      // Subió la selfie: las fotos de regalo las suma el cron, pero el link ya existe.
      growingPackFace: { select: { id: true } },
    },
  });
  if (!order) return { downloadUrl: null };

  // El canje no copia el nombre del comprador: sin esto el fotógrafo recibía "Nuevo pedido -
  // <email>" y en su panel el pedido figuraba sin nombre.
  const pack = await prisma.order.findUnique({
    where: { id: packOrderId },
    select: { buyerName: true },
  });
  if (pack?.buyerName) {
    await prisma.order.update({
      where: { id: redemptionOrderId },
      data: { buyerName: pack.buyerName },
    });
  }

  // Canje de prueba del fotógrafo (pedido DEMO): ni comprobante a la "familia", ni WhatsApp,
  // ni aviso de pedido nuevo. La descarga se prepara igual, para verla en Pedidos.
  if (!order.isTest) {
    // Si lo eligió el fotógrafo por la familia: a él no se le avisa, y a la familia sólo si trae
    // digitales (ver `familiaRecibeAvisoDelCanje`).
    const elegidoPorFotografo = await prisma.schoolPhotoChosenByPhotographer.findUnique({
      where: { redemptionOrderId },
      select: { id: true },
    });
    try {
      await runAlbumOrderPaidSideEffects({
        orderId: redemptionOrderId,
        origin: order.origin,
        items: order.items,
        paymentRef: `CANJE-PREVENTA-${packOrderId}`,
        elegidoPorFotografo: elegidoPorFotografo != null,
      });
    } catch (err) {
      console.error("[preventa_redeem] side_effects_failed", { redemptionOrderId, err });
    }
  }

  const tieneDigitales =
    order.items.some((i) => i.productType === "DIGITAL") ||
    order._count.addedPhotos > 0 ||
    order.growingPackFace != null;
  if (!tieneDigitales) return { downloadUrl: null };
  const accessToken = await getOrderDownloadCenterAccessToken(redemptionOrderId);
  if (!accessToken) return { downloadUrl: null };
  return {
    downloadUrl: resolveClientDigitalDownloadLinks({
      orderId: redemptionOrderId,
      orderCreatedAt: order.createdAt,
      accessToken,
      baseUrl,
      context: "canje_preventa",
    }).primaryClientUrl,
  };
}
