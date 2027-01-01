import "server-only";
import type { prisma, Prisma } from "@repo/db";
import { consultaAbiertaDelCliente, duenaDe } from "@/lib/consultas/duena";

type Tx = Prisma.TransactionClient;

/**
 * El vendedor/a para un presupuesto NUEVO del cliente. Primero, la dueña de la consulta del
 * presupuesto (`leadId`); nunca la de otra consulta. Sin `leadId`, la de la consulta abierta más
 * reciente. Si no hay, quien tomó su consulta de evento desde
 * «Disponibles» y la sigue atendiendo (chat en HUMANO y asignado a esa misma persona); la toma
 * más reciente si hubo varias. Un chat resuelto, devuelto al bot o derivado a otra persona ya no
 * cuenta: si el cliente vuelve a comprar otra cosa más adelante, no es venta de nadie. Los
 * presupuestos que ya quedaron atados conservan su vendedor/a sin límite de tiempo (eso no se
 * mira acá). null si no hay.
 */
export async function vendedorDelCliente(db: Tx | typeof prisma, workspaceId: string, clientId: string, leadId?: string): Promise<number | null> {
  const consulta = leadId ?? (await consultaAbiertaDelCliente(db, workspaceId, clientId));
  const duena = consulta === null ? null : await duenaDe(db, workspaceId, consulta);
  if (duena !== null) return duena;
  // `vendedorUserId` y `tomadoEn` son columnas nuevas (cast por si el cliente de Prisma local está generado sin ellas); la migración tiene que estar aplicada antes del deploy.
  const chats = (await db.fotofficeWaChat.findMany({
    where: {
      workspaceId,
      clientId,
      estado: "HUMANO",
      asignadoUserId: { not: null },
      vendedorUserId: { not: null },
      tomadoEn: { not: null },
    } as Prisma.FotofficeWaChatWhereInput,
    orderBy: { tomadoEn: "desc" } as unknown as Prisma.FotofficeWaChatOrderByWithRelationInput,
    select: { asignadoUserId: true, vendedorUserId: true } as unknown as Prisma.FotofficeWaChatSelect,
  })) as { asignadoUserId: number | null; vendedorUserId: number | null }[];
  // Prisma no compara dos columnas en el `where`: que la atienda quien la tomó se mira acá.
  return chats.find((c) => c.vendedorUserId !== null && c.asignadoUserId === c.vendedorUserId)?.vendedorUserId ?? null;
}
