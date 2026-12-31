import type { AuthUser } from "@/lib/auth";

type UserRow = Parameters<typeof import("@/lib/auth").mapPrismaUserToAuthUser>[0];

export type LoadUserDeps = {
  findUser(userId: number): Promise<UserRow | null>;
  mapUser(row: UserRow): Promise<AuthUser | null>;
};

/** Dependencias reales; se importan al usarse para que las pruebas no necesiten base de datos. */
async function realDeps(): Promise<LoadUserDeps> {
  const [{ mapPrismaUserToAuthUser }, { prisma }] = await Promise.all([import("@/lib/auth"), import("@/lib/prisma")]);
  return {
    findUser: (id) =>
      prisma.user.findUnique({
        where: { id },
        select: { id: true, email: true, name: true, role: true, isBlocked: true, emailVerifiedAt: true, allowUnpaidOrderClientData: true },
      }),
    mapUser: (row) => mapPrismaUserToAuthUser(row),
  };
}

/** Lee el usuario del token en cada pedido. Devuelve null si no existe o está bloqueado. */
export async function loadMcpUser(userId: number, deps?: LoadUserDeps): Promise<AuthUser | null> {
  const d = deps ?? (await realDeps());
  const row = await d.findUser(userId);
  if (!row || row.isBlocked) return null;
  return d.mapUser(row);
}
