/** Store en memoria: sólo para pruebas. */
import { randomUUID } from "node:crypto";
import type { OAuthStore } from "./store";
import type { OAuthClientRecord, OAuthCodeRecord, OAuthTokenRecord } from "./types";

export function createMemoryOAuthStore() {
  const clients = new Map<string, OAuthClientRecord>();
  const codes = new Map<string, OAuthCodeRecord>();
  const tokens = new Map<string, OAuthTokenRecord>();
  // Orden de alta y fecha de creación (el registro de token no las guarda).
  const created = new Map<string, { seq: number; at: Date }>();
  let seq = 0;

  const store: OAuthStore = {
    async createClient({ name, redirectUris }) {
      const rec = { id: randomUUID(), name, redirectUris: [...redirectUris] };
      clients.set(rec.id, rec);
      return { ...rec };
    },
    async getClient(id) {
      const rec = clients.get(id);
      return rec ? { ...rec } : null;
    },
    async createCode(input) {
      codes.set(input.codeHash, { ...input, id: randomUUID(), usedAt: null });
    },
    async consumeCode(codeHash, now) {
      const rec = codes.get(codeHash);
      if (!rec || rec.usedAt) return null;
      rec.usedAt = now;
      return { ...rec };
    },
    async createToken(input) {
      const rec: OAuthTokenRecord = { ...input, id: randomUUID(), revokedAt: null, lastUsedAt: null };
      tokens.set(rec.id, rec);
      created.set(rec.id, { seq: seq++, at: new Date() });
      return { ...rec };
    },
    async findTokenByAccessHash(accessHash) {
      for (const t of tokens.values()) if (t.accessHash === accessHash) return { ...t };
      return null;
    },
    async findTokenByRefreshHash(refreshHash) {
      for (const t of tokens.values()) if (t.refreshHash === refreshHash) return { ...t };
      return null;
    },
    async revokeToken(tokenId, now, userId) {
      const t = tokens.get(tokenId);
      if (!t || t.revokedAt) return false;
      if (userId !== undefined && t.userId !== userId) return false;
      t.revokedAt = now;
      return true;
    },
    async touchToken(tokenId, now) {
      const t = tokens.get(tokenId);
      if (t) t.lastUsedAt = now;
    },
    async listActiveConnections(userId, now) {
      return [...tokens.values()]
        .filter(
          (t) =>
            t.userId === userId &&
            !t.revokedAt &&
            t.refreshExpiresAt.getTime() > now.getTime(),
        )
        .sort((a, b) => created.get(b.id)!.seq - created.get(a.id)!.seq)
        .map((t) => ({
          tokenId: t.id,
          clientName: clients.get(t.clientId)?.name ?? "Cliente MCP",
          createdAt: created.get(t.id)!.at,
          lastUsedAt: t.lastUsedAt,
        }));
    },
  };

  return {
    store,
    /** Todo lo guardado, para verificar que no hay valores en crudo. */
    dump: () => ({
      clients: [...clients.values()],
      codes: [...codes.values()],
      tokens: [...tokens.values()],
    }),
  };
}
