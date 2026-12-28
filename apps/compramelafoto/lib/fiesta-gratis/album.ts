import { prisma } from "@/lib/prisma";
import { tieneFotosGratis } from "./regla";

export async function albumRegalaFotosAInvitados(albumId: number): Promise<boolean> {
  const settings = await prisma.albumSalesSettings.findUnique({
    where: { albumId },
    select: { allowedCapabilities: true },
  });
  return tieneFotosGratis(settings);
}
