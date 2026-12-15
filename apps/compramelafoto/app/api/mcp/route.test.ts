import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";
import type { AuthUser } from "@/lib/auth";
import { createMemoryOAuthStore } from "@/lib/mcp-oauth/memory-store";
import { createOAuthService } from "@/lib/mcp-oauth/service";
import { handleMcpMethodNotAllowed, handleMcpPreflight, handleMcpRequest } from "@/lib/mcp-tools/server";

const NOW = new Date("2026-12-15T15:00:00Z");
const ISSUER = "https://clf.test";

const prevEnabled = process.env.CLF_MCP_ENABLED;
const prevUrl = process.env.APP_URL;
beforeEach(() => {
  process.env.CLF_MCP_ENABLED = "1";
  process.env.APP_URL = ISSUER;
});
afterEach(() => {
  if (prevEnabled === undefined) delete process.env.CLF_MCP_ENABLED;
  else process.env.CLF_MCP_ENABLED = prevEnabled;
  if (prevUrl === undefined) delete process.env.APP_URL;
  else process.env.APP_URL = prevUrl;
});

async function setup(role: string, blocked = false) {
  const mem = createMemoryOAuthStore();
  const service = createOAuthService(mem.store, () => NOW);
  // Emite un token directamente con el store (el flujo OAuth ya se prueba en service.test.ts).
  const { createOpaqueToken } = await import("@repo/auth");
  const access = createOpaqueToken();
  const refresh = createOpaqueToken();
  await mem.store.createToken({
    clientId: "c1",
    userId: 5,
    accessHash: access.tokenHash,
    accessExpiresAt: new Date(NOW.getTime() + 3_600_000),
    refreshHash: refresh.tokenHash,
    refreshExpiresAt: new Date(NOW.getTime() + 86_400_000),
  });
  const deps = {
    service,
    loadUser: async (id: number) =>
      blocked || id !== 5 ? null : ({ id, role, allowUnpaidOrderClientData: false } as unknown as AuthUser),
    prisma: {} as PrismaClient,
    now: () => NOW,
  };
  return { deps, token: access.rawToken, mem };
}

const INIT = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } },
};

const post = (token: string | null, body: unknown = INIT, authorization?: string) =>
  new Request(`${ISSUER}/api/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(authorization ? { Authorization: authorization } : {}),
    },
    body: JSON.stringify(body),
  });

describe("endpoint /api/mcp", () => {
  it("apagado responde 404", async () => {
    delete process.env.CLF_MCP_ENABLED;
    const { deps, token } = await setup("PHOTOGRAPHER");
    assert.equal((await handleMcpRequest(post(token), deps)).status, 404);
    assert.equal(handleMcpPreflight().status, 404);
    assert.equal(handleMcpMethodNotAllowed().status, 404);
  });

  it("sin Authorization da 401 apuntando a los metadatos", async () => {
    const { deps } = await setup("PHOTOGRAPHER");
    const res = await handleMcpRequest(post(null), deps);
    assert.equal(res.status, 401);
    const h = res.headers.get("www-authenticate") ?? "";
    assert.ok(h.includes(`resource_metadata="${ISSUER}/.well-known/oauth-protected-resource"`), h);
    assert.ok(!h.includes("invalid_token"));
    assert.ok((res.headers.get("access-control-expose-headers") ?? "").includes("WWW-Authenticate"));
  });

  it("token inválido da 401 con invalid_token", async () => {
    const { deps } = await setup("PHOTOGRAPHER");
    const res = await handleMcpRequest(post("no-existe"), deps);
    assert.equal(res.status, 401);
    const h = res.headers.get("www-authenticate") ?? "";
    assert.ok(h.includes('error="invalid_token"') && h.includes("resource_metadata="), h);
  });

  it("usuario bloqueado da 401", async () => {
    const { deps, token } = await setup("PHOTOGRAPHER", true);
    assert.equal((await handleMcpRequest(post(token), deps)).status, 401);
  });

  it("usuario CUSTOMER da 403", async () => {
    const { deps, token } = await setup("CUSTOMER");
    assert.equal((await handleMcpRequest(post(token), deps)).status, 403);
  });

  it("fotógrafo: initialize responde 200 con serverInfo ComprameLaFoto y actualiza lastUsedAt", async () => {
    const { deps, token, mem } = await setup("PHOTOGRAPHER");
    const res = await handleMcpRequest(post(token), deps);
    assert.equal(res.status, 200);
    const json = (await res.json()) as { result: { serverInfo: { name: string } } };
    assert.equal(json.result.serverInfo.name, "ComprameLaFoto");
    assert.deepEqual(mem.dump().tokens[0].lastUsedAt, NOW);
  });

  it("laboratorio fotógrafo también entra y puede listar herramientas", async () => {
    const { deps, token } = await setup("LAB_PHOTOGRAPHER");
    const res = await handleMcpRequest(post(token, { jsonrpc: "2.0", id: 2, method: "tools/list" }), deps);
    assert.equal(res.status, 200);
    const json = (await res.json()) as { result: { tools: Array<{ name: string }> } };
    assert.equal(json.result.tools.length, 6);
  });

  it("GET y DELETE responden 405; OPTIONS 204 con CORS", async () => {
    assert.equal(handleMcpMethodNotAllowed().status, 405);
    const pre = handleMcpPreflight();
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get("access-control-allow-origin"), "*");
  });
});
