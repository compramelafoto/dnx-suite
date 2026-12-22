import "server-only";
import type { prisma, Prisma } from "@repo/db";

type Tx = Prisma.TransactionClient;

/**
 * Quién vendió al cliente: la persona que tomó su consulta de evento desde «Disponibles» (la más
 * reciente si hubo varias). `vendedorUserId` sólo lo pone esa toma y no se borra al resolver ni al
 * devolver al bot (aunque sí se apaga `motivoPase`), así que no se pide `motivoPase = "EVENTO"`.
 * Soltar la consulta o que se libere por tiempo sí lo borra: ahí no hay vendedor/a. null si no hay.
 */
export async function vendedorDelCliente(db: Tx | typeof prisma, workspaceId: string, clientId: string): Promise<number | null> {
  // `vendedorUserId` y `tomadoEn` son columnas nuevas: el cliente de Prisma generado puede no conocerlas todavía.
  const chat = (await db.fotofficeWaChat.findFirst({
    where: { workspaceId, clientId, vendedorUserId: { not: null }, tomadoEn: { not: null } } as Prisma.FotofficeWaChatWhereInput,
    orderBy: { tomadoEn: "desc" } as unknown as Prisma.FotofficeWaChatOrderByWithRelationInput,
    select: { vendedorUserId: true } as unknown as Prisma.FotofficeWaChatSelect,
  })) as { vendedorUserId: number | null } | null;
  return chat?.vendedorUserId ?? null;
}
