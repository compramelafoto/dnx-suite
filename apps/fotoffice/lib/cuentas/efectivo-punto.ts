import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { recordCashMovement } from "@/lib/cash/record-movement";
import { ensureCashCategory } from "@/lib/cash/collection";

/**
 * Efectivo cobrado en un punto de recepción (pedido de Daniel, 17/12/2026).
 *
 * Quien atiende el punto (Eve en Lavalle) se queda con el efectivo que le paga el cliente. Por eso,
 * cuando se anota un cobro EN EFECTIVO de un pedido de un punto que tiene reparto, en la misma
 * transacción del cobro se anota un PAGO a esa persona por EL MISMO importe (todo: también el pendrive
 * y lo que no es grabación) y su egreso «Sueldos» en la caja donde entró el cobro. La caja queda en
 * cero y en la cuenta corriente ese dinero figura como ya cobrado por ella. Si se queda con más de lo
 * que ganó, su «a pagar» queda negativo y se descuenta de lo próximo.
 *
 * El movimiento lleva `origenRef = efectivo:<cobroId>` y huella nula: la sincronización de repartos y
 * comisiones no lo toca (sólo concilia los que tienen huella). Anular el cobro lo anula a él.
 */

type Tx = Prisma.TransactionClient;

export const MODULO_CAJA_CUENTA = "equipo-cuenta" as const;
export const ORIGEN_EFECTIVO_PUNTO = "efectivo:";

/** El candado de una cuenta corriente: todo lo que escribe sus movimientos lo toma. */
export async function candadoCuenta(tx: Tx, workspaceId: string, userId: number): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`cuenta:${workspaceId}:${userId}`}))`;
}

/** Quién se queda con el efectivo cobrado en ese punto: el del reparto activo, si su cuenta está activa. */
export async function quienSeQuedaElEfectivo(workspaceId: string, puntoId: string, db: Pick<Tx, "fotofficeRepartoPunto" | "fotofficeCuenta"> = prisma): Promise<number | null> {
  const regla = await db.fotofficeRepartoPunto.findFirst({ where: { workspaceId, puntoId, activa: true }, select: { userId: true } });
  if (!regla) return null;
  const cuenta = await db.fotofficeCuenta.findFirst({ where: { workspaceId, userId: regla.userId, activa: true }, select: { id: true } });
  return cuenta ? regla.userId : null;
}

export async function pagoPorEfectivoDelPunto(
  tx: Tx,
  e: {
    workspaceId: string;
    puntoId: string;
    cobroId: string;
    pedidoNumero: string;
    montoMinor: number;
    accountId: string;
    fecha: Date;
    autorId: number | null;
  },
): Promise<boolean> {
  if (!Number.isInteger(e.montoMinor) || e.montoMinor <= 0) return false;
  const userId = await quienSeQuedaElEfectivo(e.workspaceId, e.puntoId, tx);
  if (userId === null) return false;

  await candadoCuenta(tx, e.workspaceId, userId);
  const origenRef = `${ORIGEN_EFECTIVO_PUNTO}${e.cobroId}`;
  const ya = await tx.fotofficeCuentaMovimiento.findFirst({ where: { workspaceId: e.workspaceId, origenRef }, select: { id: true } });
  if (ya) return false;

  const descripcion = `Efectivo que se quedó del pedido ${e.pedidoNumero}`;
  const mov = await tx.fotofficeCuentaMovimiento.create({
    data: {
      workspaceId: e.workspaceId,
      userId,
      fecha: e.fecha,
      tipo: "PAGO",
      aPagarMinor: -e.montoMinor,
      deudaMinor: 0,
      descripcion,
      origenRef,
      createdByUserId: e.autorId,
    },
    select: { id: true },
  });
  const categoryId = await ensureCashCategory(tx, e.workspaceId, "Sueldos", "EGRESO");
  const egreso = await recordCashMovement(tx, {
    workspaceId: e.workspaceId,
    accountId: e.accountId,
    kind: "EGRESO",
    amountMinor: e.montoMinor,
    occurredAt: e.fecha,
    description: descripcion,
    sourceModule: MODULO_CAJA_CUENTA,
    sourceRef: mov.id,
    categoryId,
    paymentMethod: "EFECTIVO",
    createdByUserId: e.autorId,
  });
  await tx.fotofficeCuentaMovimiento.update({ where: { id: mov.id }, data: { cashMovementId: egreso.id } });
  return true;
}

/**
 * Al anular un cobro: si había generado un pago automático, devuelve el egreso a revertir y anota la
 * corrección en la cuenta (la sincronización no la repite: ve el `anulaId`). Quien llama escribe el
 * contramovimiento del egreso en la Caja.
 */
export async function anularPagoPorEfectivo(
  tx: Tx,
  e: { workspaceId: string; cobroId: string; motivo: string; ahora: Date; autorId: number | null },
): Promise<string | null> {
  const mov = await tx.fotofficeCuentaMovimiento.findFirst({
    where: { workspaceId: e.workspaceId, origenRef: `${ORIGEN_EFECTIVO_PUNTO}${e.cobroId}`, tipo: "PAGO" },
    select: { id: true, userId: true, aPagarMinor: true, deudaMinor: true, descripcion: true, cashMovementId: true },
  });
  if (!mov) return null;
  await candadoCuenta(tx, e.workspaceId, mov.userId);
  const ya = await tx.fotofficeCuentaMovimiento.findFirst({ where: { workspaceId: e.workspaceId, anulaId: mov.id }, select: { id: true } });
  if (!ya) {
    await tx.fotofficeCuentaMovimiento.create({
      data: {
        workspaceId: e.workspaceId,
        userId: mov.userId,
        fecha: e.ahora,
        tipo: "CORRECCION",
        aPagarMinor: 0 - mov.aPagarMinor || 0,
        deudaMinor: 0 - mov.deudaMinor || 0,
        descripcion: `Corrección: se anuló el cobro de «${mov.descripcion}» (${e.motivo})`,
        anulaId: mov.id,
        createdByUserId: e.autorId,
      },
    });
  }
  return mov.cashMovementId;
}
