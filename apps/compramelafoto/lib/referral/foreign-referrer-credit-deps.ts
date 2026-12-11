import { prisma } from "@/lib/prisma";
import { addCreditMovement } from "@/lib/credits/store";
import { ensureFxRate } from "@/lib/international/fx-store";
import type { ForeignReferrerCreditDeps } from "./foreign-referrer-credit";
import { referralCreditRef, referralCreditReversalRef } from "./foreign-referrer-credit";

export const defaultForeignReferrerCreditDeps: ForeignReferrerCreditDeps = {
  latestArsRate: () => ensureFxRate("ARS"),
  addCredit: (m) => addCreditMovement(m),
};

/**
 * Devolución o contracargo de la venta: descuenta el crédito en dólares que se le dio a quien
 * recomendó. No hace nada si no hubo crédito; una sola vez por venta. No lanza.
 */
export async function reverseForeignReferrerCredit(saleRef: string): Promise<void> {
  try {
    const credit = await prisma.clfCreditMovement.findUnique({
      where: { externalRef: referralCreditRef(saleRef) },
      select: { userId: true, amountMinor: true, currency: true },
    });
    if (!credit || credit.amountMinor <= 0 || credit.currency !== "USD") return;
    await addCreditMovement({
      userId: credit.userId,
      currency: "USD",
      type: "ADJUSTMENT",
      bucket: "EARNED",
      amountMinor: -credit.amountMinor,
      externalRef: referralCreditReversalRef(saleRef),
      note: "Se devolvió la venta de un fotógrafo que recomendaste",
    });
  } catch (err: unknown) {
    console.error("[referral] no se pudo revertir el crédito en dólares", { saleRef, err });
  }
}
