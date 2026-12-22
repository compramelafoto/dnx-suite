import { puedeUsarAdmin } from "./config";

export type AdminUser = { id: number; role: "ADMIN" | "SUPER_ADMIN" };

export type AdminUserRow = { id: number; role: unknown; isBlocked: boolean };

type FindUser = (userId: number) => Promise<AdminUserRow | null>;

/** Lectura real; Prisma se importa al usarse para que las pruebas no necesiten base de datos. */
const findUserReal: FindUser = async (userId) => {
  const { prisma } = await import("@/lib/prisma");
  return prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, isBlocked: true },
  });
};

/**
 * Lee el usuario del token en cada pedido. Devuelve null si no existe, está bloqueado o no puede
 * usar el conector: así, sacarlo de la lista o bloquearlo corta el acceso en el pedido siguiente.
 */
export async function loadAdmin(userId: number, findUser: FindUser = findUserReal): Promise<AdminUser | null> {
  const row = await findUser(userId);
  if (!row || row.isBlocked || !puedeUsarAdmin(row)) return null;
  return { id: row.id, role: String(row.role) as AdminUser["role"] };
}
