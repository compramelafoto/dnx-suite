/** Lo que ve el fotógrafo en "Mis créditos" (servidor). */
import { prisma } from "@/lib/prisma";
import { computeBalance, earnedLots, walletCurrencyFor, type CreditCurrency } from "./ledger";
import { listCreditMovements } from "./store";
import { creditMovementLabel } from "./labels";

const SOON_MS = 30 * 24 * 60 * 60 * 1000;

export async function walletCurrencyOfUser(userId: number): Promise<CreditCurrency> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { countryCode: true } });
  return walletCurrencyFor(u?.countryCode ?? null);
}

export async function creditsView(userId: number, currency: CreditCurrency, now = new Date()) {
  const movements = await listCreditMovements(userId, currency);
  const balance = computeBalance(movements, currency);
  const soon = earnedLots(movements)
    .filter((l) => l.expiresAt && l.expiresAt.getTime() - now.getTime() <= SOON_MS)
    .map((l) => ({ amountMinor: l.remainingMinor, expiresAt: l.expiresAt!.toISOString() }));
  return {
    currency,
    balanceMinor: balance.balanceMinor,
    purchasedMinor: balance.purchasedMinor,
    earnedMinor: balance.earnedMinor,
    advanceDebtMinor: balance.advanceDebtMinor,
    expiringSoon: soon,
    movements: movements.slice(0, 50).map((m) => ({
      id: m.id,
      label: creditMovementLabel(m),
      amountMinor: m.amountMinor,
      expiresAt: m.expiresAt ? m.expiresAt.toISOString() : null,
      createdAt: m.createdAt.toISOString(),
    })),
  };
}

export type CreditsView = Awaited<ReturnType<typeof creditsView>>;
