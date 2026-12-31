/** Tarea diaria: vence créditos ganados no usados y avisa 30 días antes (servidor). */
import { prisma } from "@/lib/prisma";
import { queueEmail } from "@/lib/email-queue";
import { planExpirations, type CreditCurrency } from "./ledger";
import { addCreditMovement, listCreditMovements } from "./store";
import { planExpiryWarnings, EXPIRY_WARNING_DAYS } from "./expiry";
import { formatCredits } from "./labels";

const DAY_MS = 24 * 60 * 60 * 1000;

export async function runCreditExpirations(now = new Date()) {
  const horizon = new Date(now.getTime() + EXPIRY_WARNING_DAYS * DAY_MS);
  const wallets = await prisma.clfCreditMovement.findMany({
    where: { bucket: "EARNED", amountMinor: { gt: 0 }, expiresAt: { not: null, lte: horizon } },
    select: { userId: true, currency: true },
    distinct: ["userId", "currency"],
  });
  let expired = 0;
  let warned = 0;
  const appUrl = process.env.APP_URL || "https://compramelafoto.com";
  const link = `${appUrl}/fotografo/configuracion?tab=saldo`;
  for (const w of wallets) {
    const currency = w.currency as CreditCurrency;
    const movements = await listCreditMovements(w.userId, currency);
    for (const e of planExpirations(movements, now)) {
      const created = await addCreditMovement({
        userId: w.userId,
        currency,
        type: "EXPIRATION",
        bucket: "EARNED",
        amountMinor: e.amountMinor,
        externalRef: `exp:${e.lotId}`,
        note: "Vencieron créditos ganados que no se usaron",
      });
      if (created) expired++;
    }
    const warnings = planExpiryWarnings(movements, now);
    if (!warnings.length) continue;
    const user = await prisma.user.findUnique({ where: { id: w.userId }, select: { email: true } });
    if (!user?.email) continue;
    for (const l of warnings) {
      const date = l.expiresAt.toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" });
      const body =
        `Tenés ${formatCredits(l.amountMinor, currency)} en créditos de CompraMeLaFoto que vencen el ${date}.\n\n` +
        `Usalos antes de esa fecha para no perderlos: ${link}`;
      const r = await queueEmail({
        to: user.email,
        subject: "Tus créditos de CompraMeLaFoto están por vencer",
        body,
        htmlBody: body
          .split("\n\n")
          .map((p) => `<p>${p.replace(link, `<a href="${link}">${link}</a>`)}</p>`)
          .join(""),
        idempotencyKey: `credits-expiry-warning:${l.lotId}`,
      });
      if (r.queued) warned++;
    }
  }
  return { wallets: wallets.length, expired, warned };
}
