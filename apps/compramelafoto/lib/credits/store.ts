/**
 * Billetera de créditos de CLF: lectura y escritura del libro `ClfCreditMovement`.
 * Las reglas de saldo están en `./ledger.ts`; acá sólo se guarda y se lee.
 * Cada escritura es única por pedido (`orderId` + `type`) o por referencia externa.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { computeBalance, type CreditBucket, type CreditCurrency } from "./ledger";

export function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

/** Movimientos de una billetera, del más nuevo al más viejo. */
export async function listCreditMovements(userId: number, currency: CreditCurrency) {
  return prisma.clfCreditMovement.findMany({
    where: { userId, currency },
    orderBy: { createdAt: "desc" },
  });
}

export async function getCreditBalance(userId: number, currency: CreditCurrency) {
  const movements = await listCreditMovements(userId, currency);
  return { ...computeBalance(movements, currency), movements };
}

export type NewCreditMovement = {
  userId: number;
  currency: CreditCurrency;
  amountMinor: number;
  type: string;
  bucket?: CreditBucket;
  expiresAt?: Date | null;
  orderId?: number | null;
  externalRef?: string | null;
  serviceRef?: string | null;
  localCurrency?: string | null;
  localAmount?: number | null;
  fxUnitsPerUsd?: string | null;
  fxRateId?: string | null;
  note?: string | null;
  createdByUserId?: number | null;
};

function toData(m: NewCreditMovement) {
  return {
    userId: m.userId,
    currency: m.currency,
    amountMinor: Math.round(m.amountMinor),
    bucket: m.bucket ?? "PURCHASED",
    type: m.type,
    expiresAt: m.expiresAt ?? null,
    orderId: m.orderId ?? null,
    externalRef: m.externalRef ?? null,
    serviceRef: m.serviceRef ?? null,
    localCurrency: m.localCurrency ?? null,
    localAmount: m.localAmount ?? null,
    fxUnitsPerUsd: m.fxUnitsPerUsd ?? null,
    fxRateId: m.fxRateId ?? null,
    note: m.note ?? null,
    createdByUserId: m.createdByUserId ?? null,
  };
}

/** Crea un movimiento. Devuelve `false` si ya existía (mismo pedido+tipo o misma referencia). */
export async function addCreditMovement(m: NewCreditMovement): Promise<boolean> {
  try {
    await prisma.clfCreditMovement.create({ data: toData(m) });
    return true;
  } catch (err) {
    if (isUniqueViolation(err)) return false;
    throw err;
  }
}

/** Crea varios movimientos juntos (todos o ninguno). `false` si alguno ya existía. */
export async function addCreditMovements(list: NewCreditMovement[]): Promise<boolean> {
  try {
    await prisma.$transaction(list.map((m) => prisma.clfCreditMovement.create({ data: toData(m) })));
    return true;
  } catch (err) {
    if (isUniqueViolation(err)) return false;
    throw err;
  }
}

/** ¿Alguna de estas cuentas ya tiene un movimiento de este tipo? (p. ej. el adelanto). */
export async function findFirstCreditOfType(userIds: number[], type: string) {
  return prisma.clfCreditMovement.findFirst({
    where: { type, userId: { in: userIds } },
    select: { userId: true },
  });
}

/** Últimas recargas/compras de créditos de todas las billeteras de una moneda. */
export async function listRecentPurchases(currency: CreditCurrency, take = 100) {
  return prisma.clfCreditMovement.findMany({
    where: { type: "PURCHASE", currency },
    orderBy: { createdAt: "desc" },
    take,
  });
}
