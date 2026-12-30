import { prisma } from "@/lib/prisma";
import { FOTOS_GRATIS_INVITADOS, tieneFotosGratis } from "./regla";

export async function albumRegalaFotosAInvitados(albumId: number): Promise<boolean> {
  const settings = await prisma.albumSalesSettings.findUnique({
    where: { albumId },
    select: { allowedCapabilities: true },
  });
  return tieneFotosGratis(settings);
}

/** Álbumes que regalan fotos: no reciben los correos de «ver y comprar». */
export async function albumesQueRegalanFotos(): Promise<Set<number>> {
  const filas = await prisma.albumSalesSettings.findMany({
    where: { allowedCapabilities: { has: FOTOS_GRATIS_INVITADOS } },
    select: { albumId: true },
  });
  return new Set(filas.map((f) => f.albumId));
}
