import type { PrismaClient } from "@prisma/client";
import type {
  OAuthClientRecord,
  OAuthCodeRecord,
  OAuthConnection,
  OAuthTokenRecord,
} from "./types";

export interface OAuthStore {
  createClient(input: { name: string; redirectUris: string[] }): Promise<OAuthClientRecord>;
  getClient(id: string): Promise<OAuthClientRecord | null>;

  createCode(input: Omit<OAuthCodeRecord, "id" | "usedAt">): Promise<void>;
  /**
   * Marca el código como usado de forma atómica y lo devuelve. Devuelve null
   * si no existe o si ya estaba usado (un solo uso).
   */
  consumeCode(codeHash: string, now: Date): Promise<OAuthCodeRecord | null>;

  createToken(
    input: Omit<OAuthTokenRecord, "id" | "revokedAt" | "lastUsedAt">,
  ): Promise<OAuthTokenRecord>;
  findTokenByAccessHash(accessHash: string): Promise<OAuthTokenRecord | null>;
  findTokenByRefreshHash(refreshHash: string): Promise<OAuthTokenRecord | null>;
  /**
   * Revoca el token de forma atómica. `userId` es opcional: si se pasa, sólo
   * revoca si pertenece a ese usuario. Devuelve true si lo revocó ahora.
   */
  revokeToken(tokenId: string, now: Date, userId?: number): Promise<boolean>;
  touchToken(tokenId: string, now: Date): Promise<void>;
  /**
   * Conexiones activas del usuario: tokens no revocados cuyo token de
   * actualización todavía no venció (aunque el de acceso sí). Más nueva primero.
   */
  listActiveConnections(userId: number, now: Date): Promise<OAuthConnection[]>;
}

export function createPrismaOAuthStore(prisma: PrismaClient): OAuthStore {
  return {
    async createClient({ name, redirectUris }) {
      const row = await prisma.mcpOAuthClient.create({ data: { name, redirectUris } });
      return { id: row.id, name: row.name, redirectUris: row.redirectUris };
    },
    async getClient(id) {
      const row = await prisma.mcpOAuthClient.findUnique({ where: { id } });
      return row ? { id: row.id, name: row.name, redirectUris: row.redirectUris } : null;
    },

    async createCode(input) {
      await prisma.mcpOAuthCode.create({ data: input });
    },
    async consumeCode(codeHash, now) {
      const claimed = await prisma.mcpOAuthCode.updateMany({
        where: { codeHash, usedAt: null },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) return null;
      return prisma.mcpOAuthCode.findUnique({ where: { codeHash } });
    },

    async createToken(input) {
      return prisma.mcpOAuthToken.create({ data: input });
    },
    async findTokenByAccessHash(accessHash) {
      return prisma.mcpOAuthToken.findUnique({ where: { accessHash } });
    },
    async findTokenByRefreshHash(refreshHash) {
      return prisma.mcpOAuthToken.findUnique({ where: { refreshHash } });
    },
    async revokeToken(tokenId, now, userId) {
      const res = await prisma.mcpOAuthToken.updateMany({
        where: { id: tokenId, revokedAt: null, ...(userId !== undefined ? { userId } : {}) },
        data: { revokedAt: now },
      });
      return res.count === 1;
    },
    async touchToken(tokenId, now) {
      await prisma.mcpOAuthToken.updateMany({
        where: { id: tokenId },
        data: { lastUsedAt: now },
      });
    },
    async listActiveConnections(userId, now) {
      const rows = await prisma.mcpOAuthToken.findMany({
        where: { userId, revokedAt: null, refreshExpiresAt: { gt: now } },
        select: {
          id: true,
          createdAt: true,
          lastUsedAt: true,
          client: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
      });
      return rows.map((r) => ({
        tokenId: r.id,
        clientName: r.client.name,
        createdAt: r.createdAt,
        lastUsedAt: r.lastUsedAt,
      }));
    },
  };
}
