import { OrganizerCommissionWithdrawalStatus, prisma } from "@/lib/prisma";
import { markPaidWithdrawalInTx } from "@/lib/admin-organizer-withdrawal-actions";
import { poolSinLiquidar, retirosCubiertos, saldoPendiente } from "./deuda-organizador-cuentas";

/**
 * Deuda vieja con un organizador, pagada con el recargo de la plataforma.
 *
 * Antes del cobro dividido, la comisión del organizador entraba a la cuenta de la plataforma y
 * se le pagaba a mano con un retiro. Para los organizadores de esta lista, mientras tengan
 * retiros sin pagar, en cada venta que sale con cobro dividido la plataforma le pasa su parte
 * del recargo (lo que le queda después de los referidores y de reservar la comisión de Mercado
 * Pago, que paga ella como dueña de la orden: `RESERVA_COSTO_MP_SOBRE_TOTAL`). Pedido de Daniel del
 * 01/12/2026 para el Club 9 de Julio. Sin cobro dividido no cambia nada: la venta la cobra el
 * fotógrafo y el recargo, la plataforma, como siempre.
 *
 * Cómo se lleva la cuenta, sin columnas nuevas:
 * - lo aplicado queda en la marca de cada pedido pagado (`reparto.deudaOrganizador`);
 * - con lo aplicado se liquidan retiros enteros, del más viejo al más nuevo, con la misma
 *   acción del panel de administración y la referencia `REFERENCIA_LIQUIDACION`;
 * - saldo = retiros abiertos − (aplicado − ya liquidado con esa referencia).
 */
export const ORGANIZADORES_CON_DEUDA_POR_FEE: ReadonlySet<number> = new Set([503]);

/** Referencia de pago de los retiros que se liquidaron con el recargo (no la usa nadie más). */
export const REFERENCIA_LIQUIDACION = "Descontado del fee de la plataforma (cobro dividido)";

/** Administrador que figura como revisor de las liquidaciones automáticas (el mismo que pagó los anteriores). */
const ADMIN_LIQUIDADOR_USER_ID = 1;

const ABIERTOS = [OrganizerCommissionWithdrawalStatus.REQUESTED, OrganizerCommissionWithdrawalStatus.APPROVED];

type Db = Pick<typeof prisma, "$queryRaw" | "organizerCommissionWithdrawalRequest">;

async function totales(db: Db, organizerUserId: number) {
  const abiertos = await db.organizerCommissionWithdrawalRequest.aggregate({
    where: { organizerUserId, status: { in: ABIERTOS } },
    _sum: { amount: true },
  });
  const liquidados = await db.organizerCommissionWithdrawalRequest.aggregate({
    where: {
      organizerUserId,
      status: OrganizerCommissionWithdrawalStatus.PAID,
      paymentReference: REFERENCIA_LIQUIDACION,
    },
    _sum: { amount: true },
  });
  // Un pedido del carrito de evento lleva su reparto en la marca del grupo; uno suelto, en la
  // del piloto. Se toma el mayor de los dos para no contar dos veces el mismo pedido.
  const filas = await db.$queryRaw<Array<{ aplicado: unknown }>>`
    SELECT COALESCE(SUM(GREATEST(
      COALESCE(("pricingSnapshot"->'split1nPiloto'->'reparto'->>'deudaOrganizador')::numeric, 0),
      COALESCE(("pricingSnapshot"->'split1nGrupo'->'cobro'->'reparto'->>'deudaOrganizador')::numeric, 0)
    )), 0) AS aplicado
    FROM "Order"
    WHERE status = 'PAID'
      AND (
        "pricingSnapshot"->'split1nPiloto'->>'organizadorUserId' = ${String(organizerUserId)}
        OR "pricingSnapshot"->'split1nGrupo'->'cobro'->>'organizadorUserId' = ${String(organizerUserId)}
      )`;
  return {
    abiertos: Number(abiertos._sum.amount ?? 0),
    liquidado: Number(liquidados._sum.amount ?? 0),
    aplicado: Number(filas[0]?.aplicado ?? 0),
  };
}

/**
 * Saldo a pagarle con el recargo en la próxima venta. 0 si no está en la lista o si algo falla:
 * esto nunca frena un cobro.
 */
export async function saldoDeudaOrganizador(organizerUserId: number | null | undefined): Promise<number> {
  if (organizerUserId == null || !ORGANIZADORES_CON_DEUDA_POR_FEE.has(organizerUserId)) return 0;
  try {
    const t = await totales(prisma, organizerUserId);
    return saldoPendiente(t.abiertos, t.aplicado, t.liquidado);
  } catch (err: unknown) {
    console.error("[deuda-organizador] saldo_fallido", {
      organizerUserId,
      error: err instanceof Error ? err.message : String(err),
    });
    return 0;
  }
}

/**
 * Da por pagados los retiros que ya cubre lo aplicado. Se llama al acreditarse una venta que
 * le pagó deuda. Es idempotente: vuelve a calcular todo desde la base, con un candado por
 * organizador para que dos ventas simultáneas no liquiden el mismo retiro.
 */
export async function liquidarRetirosCubiertos(organizerUserId: number): Promise<number[]> {
  if (!ORGANIZADORES_CON_DEUDA_POR_FEE.has(organizerUserId)) return [];
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`deuda-organizador-${organizerUserId}`}))::text`;
    const t = await totales(tx, organizerUserId);
    const abiertos = await tx.organizerCommissionWithdrawalRequest.findMany({
      where: { organizerUserId, status: { in: ABIERTOS } },
      orderBy: [{ requestedAt: "asc" }, { id: "asc" }],
      select: { id: true, amount: true },
    });
    const ids = retirosCubiertos(
      abiertos.map((r) => ({ id: r.id, monto: Number(r.amount) })),
      poolSinLiquidar(t.aplicado, t.liquidado),
    );
    for (const withdrawalId of ids) {
      await markPaidWithdrawalInTx(tx, {
        withdrawalId,
        adminUserId: ADMIN_LIQUIDADOR_USER_ID,
        paymentReference: REFERENCIA_LIQUIDACION,
        adminNotes: "Liquidado solo: el recargo de la plataforma de las ventas con cobro dividido cubrió este retiro.",
      });
    }
    if (ids.length > 0) console.info("[deuda-organizador] retiros_liquidados", { organizerUserId, ids });
    return ids;
  });
}
