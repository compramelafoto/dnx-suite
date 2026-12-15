/** Store en memoria: sólo para pruebas. */
import { randomUUID } from "node:crypto";
import type { OAuthStore } from "./store";
import type { OAuthClientRecord, OAuthCodeRecord, OAuthTokenRecord } from "./types";

export function createMemoryOAuthStore() {
  const clients = new Map<string, OAuthClientRecord>();
  const codes = new Map<string, OAuthCodeRecord>();
  const tokens = new Map<string, OAuthTokenRecord>();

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
