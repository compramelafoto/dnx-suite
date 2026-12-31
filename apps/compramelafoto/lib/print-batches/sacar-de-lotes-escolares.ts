import type { Prisma } from "@/lib/prisma";

/** Lo que se usa de la base: así se puede probar sin Prisma. */
type Tx = Pick<Prisma.TransactionClient, "printBatch" | "printBatchEntry" | "schoolCopiesPrintJob">;

/**
 * Saca de sus lotes escolares los trabajos que vuelven a «Para imprimir», para que el laboratorio
 * deje de verlos en el enlace. El lote que se queda sin trabajos se anula; si ya se le pagó al
 * laboratorio se cierra, para no perder la constancia del pago (lo mismo que en «Impresiones»).
 *
 * `disenos` son libritos y `ordenes`, pedidos de canje de sólo copias. Los lotes ya cerrados o
 * anulados no se tocan. Va dentro de la misma transacción que limpia los trabajos.
 */
export async function sacarDeLotesEscolares(
  tx: Tx,
  piezas: { disenos: number[]; ordenes: number[] },
  ahora: Date,
): Promise<void> {
  const trabajosDeCopias = piezas.ordenes.length
    ? await tx.schoolCopiesPrintJob.findMany({ where: { orderId: { in: piezas.ordenes } }, select: { id: true } })
    : [];
  if (piezas.disenos.length === 0 && trabajosDeCopias.length === 0) return;

  const filas = await tx.printBatchEntry.findMany({
    where: {
      quitadoAt: null,
      batch: { tipo: "ESCOLAR", estado: { notIn: ["CERRADO", "ANULADO"] } },
      OR: [
        { designProjectId: { in: piezas.disenos } },
        { schoolCopiesJobId: { in: trabajosDeCopias.map((t) => t.id) } },
      ],
    },
    select: { id: true, batchId: true },
  });
  if (filas.length === 0) return;
  await tx.printBatchEntry.updateMany({ where: { id: { in: filas.map((f) => f.id) } }, data: { quitadoAt: ahora } });

  const vacios: Prisma.PrintBatchWhereInput = {
    id: { in: [...new Set(filas.map((f) => f.batchId))] },
    estado: { notIn: ["CERRADO", "ANULADO"] },
    entries: { none: { quitadoAt: null } },
  };
  await tx.printBatch.updateMany({ where: { ...vacios, pagadoAlLabAt: null }, data: { estado: "ANULADO" } });
  await tx.printBatch.updateMany({
    where: { ...vacios, pagadoAlLabAt: { not: null } },
    data: { estado: "CERRADO", cerradoAt: ahora },
  });
}
