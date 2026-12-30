import "server-only";
import { prisma } from "@/lib/prisma";
import { ACCESO_KEY, puedeVer } from "./acceso-reglas";

export async function puedeVerImprimirYEntregar(userId: number): Promise<boolean> {
  const ajuste = await prisma.systemSettings.findUnique({ where: { key: ACCESO_KEY }, select: { value: true, isActive: true } });
  return puedeVer(ajuste, userId);
}
