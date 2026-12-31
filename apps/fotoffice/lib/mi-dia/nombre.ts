import "server-only";
import { prisma } from "@repo/db";
import { nombreParaSaludo } from "../equipo/ficha";

/** Cómo llamar a una persona del equipo: el apodo de su ficha, o su nombre o correo. */
export async function nombreDe(workspaceId: string, userId: number): Promise<string> {
  const [ficha, usuario] = await Promise.all([
    prisma.fotofficeEquipoFicha.findFirst({ where: { workspaceId, userId }, select: { apodo: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } }),
  ]);
  return nombreParaSaludo({ apodo: ficha?.apodo ?? null, name: usuario?.name ?? null, email: usuario?.email ?? "" });
}
