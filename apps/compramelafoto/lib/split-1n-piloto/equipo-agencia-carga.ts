import { prisma } from "@/lib/prisma";
import { effectiveCommissionBps } from "@/lib/agencies/rules";
import type { EquipoDelPedido } from "./cobro";

/**
 * Equipo de la agencia dueña del álbum, con el receptor de Mercado Pago de cada fotógrafo
 * (`receiverByUserId`, sólo consentimientos aceptados). `null` si el álbum no es de una agencia
 * o si su dueño ya no es el dueño de la agencia: en ese caso la agencia cobra todo, como siempre.
 */
export async function cargarEquipoDelPedido(params: {
  albumId: number;
  albumOwnerUserId: number | null;
  items: Array<{ productType: string; subtotalCents: number; photo: { userId: number | null } | null }>;
  receiverByUserId: Map<number, string>;
}): Promise<EquipoDelPedido | null> {
  const fila = await prisma.agencyAlbum.findUnique({
    where: { albumId: params.albumId },
    select: { agency: { select: { id: true, ownerUserId: true, defaultCommissionBps: true } } },
  });
  const agencia = fila?.agency;
  if (!agencia || agencia.ownerUserId !== params.albumOwnerUserId) return null;

  const miembros = await prisma.agencyMember.findMany({
    where: { agencyId: agencia.id, status: "ACTIVE" },
    select: { userId: true, commissionBps: true },
  });
  return {
    ownerUserId: agencia.ownerUserId,
    // `subtotalCents` son pesos enteros, como `totalCents`.
    lineas: params.items
      .filter((it) => it.productType === "DIGITAL")
      .map((it) => ({ authorUserId: it.photo?.userId ?? agencia.ownerUserId, subtotalPesos: it.subtotalCents })),
    miembros: miembros.map((m) => ({
      userId: m.userId,
      commissionBps: effectiveCommissionBps(m, agencia),
      receptor: params.receiverByUserId.get(m.userId) ?? null,
    })),
  };
}
