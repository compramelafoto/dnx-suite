import "server-only";
import type { Prisma } from "@repo/db";

type Tx = Prisma.TransactionClient;

/**
 * Al tomar una consulta de evento desde Disponibles, los presupuestos del cliente que todavía no
 * tienen pedido ni vendedor/a pasan a quien tomó: la venta es suya y le llegan el seguimiento y los
 * avisos (`ownerUserId`). Uno que ya tiene vendedor/a lo conserva. Devuelve cuántos cambió.
 * Corre dentro de la transacción de `tomar`.
 */
export async function asignarPresupuestosAbiertos(tx: Tx, workspaceId: string, clientId: string, userId: number): Promise<number> {
  // `vendedorUserId` es columna nueva: el cliente de Prisma generado puede no conocerla todavía.
  const candidatos = (await tx.fotofficePresupuesto.findMany({
    where: { workspaceId, clientId, vendedorUserId: null } as Prisma.FotofficePresupuestoWhereInput,
    select: { id: true },
  })) as { id: string }[];
  if (candidatos.length === 0) return 0;
  const ids = candidatos.map((p) => p.id);
  const conPedido = (await tx.fotofficePedido.findMany({
    where: { workspaceId, presupuestoId: { in: ids } },
    select: { presupuestoId: true },
  })) as { presupuestoId: string | null }[];
  const ocupados = new Set(conPedido.map((p) => p.presupuestoId));
  const libres = ids.filter((id) => !ocupados.has(id));
  if (libres.length === 0) return 0;
  const r = await tx.fotofficePresupuesto.updateMany({
    where: { id: { in: libres }, workspaceId, vendedorUserId: null } as Prisma.FotofficePresupuestoWhereInput,
    data: { vendedorUserId: userId, ownerUserId: userId } as Prisma.FotofficePresupuestoUncheckedUpdateManyInput,
  });
  return r.count;
}
