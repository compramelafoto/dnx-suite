import { prisma } from "@/lib/prisma";
import { queueEmail } from "@/lib/email-queue";
import { latestFxRate } from "./fx-store";
import { giftAdvanceIfEligible, recordCommission } from "./wallet-store";
import type { IntlCommissionDeps } from "./intl-finalize";

function usd(cents: number): string {
  return new Intl.NumberFormat("es-AR", { style: "currency", currency: "USD" }).format(cents / 100);
}

export const defaultIntlCommissionDeps: IntlCommissionDeps = {
  loadOrder: async (orderId) => {
    const o = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        currency: true,
        pricingSnapshot: true,
        album: { select: { userId: true, user: { select: { email: true } } } },
      },
    });
    if (!o) return null;
    return {
      id: o.id,
      currency: o.currency,
      pricingSnapshot: o.pricingSnapshot,
      ownerUserId: o.album?.userId ?? null,
      ownerEmail: o.album?.user?.email ?? null,
    };
  },
  latestFxRate,
  recordCommission,
  giftAdvanceIfEligible,
  sendAdvanceGiftEmail: async (to, amountUsdCents) => {
    const appUrl = process.env.APP_URL || "https://compramelafoto.com";
    const link = `${appUrl}/fotografo/configuracion?tab=saldo`;
    const body =
      `¡Felicitaciones por tu primera venta en CompraMeLaFoto!\n\n` +
      `Estás entre los primeros 50 fotógrafos de afuera de Argentina que empezaron a vender, así que el adelanto de ${usd(amountUsdCents)} que te dimos para arrancar ahora es un regalo: no lo tenés que devolver.\n\n` +
      `Ese saldo sigue pagando las comisiones de tus próximas ventas. Lo podés ver acá: ${link}`;
    await queueEmail({
      to,
      subject: "Tu adelanto de CompraMeLaFoto ahora es un regalo",
      body,
      htmlBody: body
        .split("\n\n")
        .map((p) => `<p>${p.replace(link, `<a href="${link}">${link}</a>`)}</p>`)
        .join(""),
      idempotencyKey: `intl-advance-gift:${to}`,
    });
  },
  sendLowBalanceEmail: async (to, balanceUsdCents) => {
    const appUrl = process.env.APP_URL || "https://compramelafoto.com";
    const link = `${appUrl}/fotografo/configuracion?tab=saldo`;
    const body =
      `Tu saldo de CompraMeLaFoto es de ${usd(balanceUsdCents)}.\n\n` +
      `Cuando llegue a cero, tus álbumes dejan de aceptar compras nuevas hasta que recargues.\n\n` +
      `Podés recargar desde acá: ${link}`;
    await queueEmail({
      to,
      subject: "Tu saldo de CompraMeLaFoto está por terminarse",
      body,
      htmlBody: body
        .split("\n\n")
        .map((p) => `<p>${p.replace(link, `<a href="${link}">${link}</a>`)}</p>`)
        .join(""),
      idempotencyKey: `intl-low-balance:${to}:${new Date().toISOString().slice(0, 10)}`,
    });
  },
  sendSalesPausedEmail: async (to, balanceUsdCents) => {
    const appUrl = process.env.APP_URL || "https://compramelafoto.com";
    const link = `${appUrl}/fotografo/configuracion?tab=saldo`;
    const body =
      `Tu saldo de CompraMeLaFoto llegó a ${usd(balanceUsdCents)} y tus álbumes dejaron de aceptar compras nuevas.\n\n` +
      `Recargá para reactivar las ventas al instante: ${link}`;
    await queueEmail({
      to,
      subject: "Tus ventas en CompraMeLaFoto están pausadas",
      body,
      htmlBody: body
        .split("\n\n")
        .map((p) => `<p>${p.replace(link, `<a href="${link}">${link}</a>`)}</p>`)
        .join(""),
      idempotencyKey: `intl-sales-paused:${to}:${new Date().toISOString().slice(0, 10)}`,
    });
  },
};
