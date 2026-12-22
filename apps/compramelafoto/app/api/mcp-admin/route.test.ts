import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";
import { loadAdmin, type AdminUserRow } from "@/lib/mcp-admin/load-admin";
import { createAdminOAuthService } from "@/lib/mcp-admin/oauth";
import {
  handleAdminMcpMethodNotAllowed,
  handleAdminMcpPreflight,
  handleAdminMcpRequest,
} from "@/lib/mcp-admin/server";
import { createMemoryOAuthStore } from "@/lib/mcp-oauth/memory-store";
import { createOAuthService } from "@/lib/mcp-oauth/service";
import { isOAuthError } from "@/lib/mcp-oauth/types";

const NOW = new Date("2026-12-22T15:00:00Z");
const ISSUER = "https://clf.test";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

const VARIABLES = ["CLF_ADMIN_MCP_ENABLED", "CLF_ADMIN_MCP_USER_IDS", "APP_URL"] as const;
const previas = VARIABLES.map((k) => [k, process.env[k]] as const);
beforeEach(() => {
  process.env.CLF_ADMIN_MCP_ENABLED = "1";
  process.env.CLF_ADMIN_MCP_USER_IDS = "1";
  process.env.APP_URL = ISSUER;
});
afterEach(() => {
  for (const [k, v] of previas) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

/** Emite los tokens con el flujo real; `loadAdmin` es el de verdad, con la base reemplazada por `row`. */
async function setup(cambios: Partial<AdminUserRow> = {}) {
  const mem = createMemoryOAuthStore();
  const service = createAdminOAuthService(mem.store, () => NOW);
  const fotografos = createOAuthService(mem.store, () => NOW);
  const client = await service.registerClient({ client_name: "Claude", redirect_uris: [REDIRECT] });
  assert.ok(!isOAuthError(client));
  const datos = { clientId: client.client_id, userId: 1, redirectUri: REDIRECT, codeChallenge: CHALLENGE };
  const canje = (code: string) => ({ code, clientId: client.client_id, redirectUri: REDIRECT, codeVerifier: VERIFIER });

  const code = await service.issueCode(datos);
  assert.ok(typeof code === "string");
  const par = await service.exchangeCode(canje(code));
  assert.ok(!isOAuthError(par));

  const codeFotografo = await fotografos.issueCode({ ...datos, scope: "clf.read clf.write" });
  assert.ok(typeof codeFotografo === "string");
  const parFotografo = await fotografos.exchangeCode(canje(codeFotografo));
  assert.ok(!isOAuthError(parFotografo));

  const row: AdminUserRow = { id: 1, role: "ADMIN", email: "admin@clf.test", isBlocked: false, ...cambios };
  const deps = {
    service,
    loadAdmin: (id: number) => loadAdmin(id, async (buscado) => (buscado === row.id ? row : null)),
    prisma: {} as PrismaClient,
    now: () => NOW,
    consultar: null,
  };
  return { deps, row, token: par.access_token, tokenFotografo: parFotografo.access_token };
}

const INIT = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } },
};

const post = (authorization?: string) =>
  new Request(`${ISSUER}/api/mcp-admin`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(authorization ? { Authorization: authorization } : {}),
    },
    body: JSON.stringify(INIT),
  });

const bearer = (token: string) => post(`Bearer ${token}`);

const METADATA = `resource_metadata="${ISSUER}/.well-known/oauth-protected-resource/api/mcp-admin"`;

describe("loadAdmin", () => {
  const fila = { id: 1, role: "SUPER_ADMIN", email: "a@clf.test", isBlocked: false };

  it("devuelve sólo id, rol y correo", async () => {
    assert.deepEqual(await loadAdmin(1, async () => fila), { id: 1, role: "SUPER_ADMIN", email: "a@clf.test" });
  });

  it("null si no existe, está bloqueado, tiene otro rol o no está en la lista", async () => {
    assert.equal(await loadAdmin(1, async () => null), null);
    assert.equal(await loadAdmin(1, async () => ({ ...fila, isBlocked: true })), null);
    assert.equal(await loadAdmin(1, async () => ({ ...fila, role: "PHOTOGRAPHER" })), null);
    assert.equal(await loadAdmin(2, async () => ({ ...fila, id: 2 })), null);
  });
});

describe("endpoint /api/mcp-admin", () => {
  it("apagado responde 404 en POST, GET y OPTIONS", async () => {
    const { deps, token } = await setup();
    delete process.env.CLF_ADMIN_MCP_ENABLED;
    assert.equal((await handleAdminMcpRequest(bearer(token), deps)).status, 404);
    assert.equal(handleAdminMcpMethodNotAllowed().status, 404);
    assert.equal(handleAdminMcpPreflight().status, 404);
  });

  it("sin Authorization da 401 apuntando a los metadatos del conector de admin", async () => {
    const { deps } = await setup();
    const res = await handleAdminMcpRequest(post(), deps);
    assert.equal(res.status, 401);
    const h = res.headers.get("www-authenticate") ?? "";
    assert.ok(h.includes(METADATA), h);
    assert.ok(!h.includes("invalid_token"), h);
    assert.ok((res.headers.get("access-control-expose-headers") ?? "").includes("WWW-Authenticate"));
    assert.equal(res.headers.get("cache-control"), "no-store");
  });

  it("token de fotógrafo, inventado o mal formado da 401 con invalid_token", async () => {
    const { deps, tokenFotografo } = await setup();
    for (const req of [bearer(tokenFotografo), bearer("clfa_no-existe"), post("Basic abc")]) {
      const res = await handleAdminMcpRequest(req, deps);
      assert.equal(res.status, 401);
      const h = res.headers.get("www-authenticate") ?? "";
      assert.ok(h.includes('error="invalid_token"') && h.includes(METADATA), h);
    }
  });

  it("admin fuera de la lista, bloqueado o sin el rol da 403", async () => {
    const casos: Array<[string, Partial<AdminUserRow>, string]> = [
      ["fuera de la lista", {}, "2"],
      ["lista vacía", {}, ""],
      ["bloqueado", { isBlocked: true }, "1"],
      ["otro rol", { role: "PHOTOGRAPHER" }, "1"],
    ];
    for (const [caso, cambios, lista] of casos) {
      const { deps, token } = await setup(cambios);
      process.env.CLF_ADMIN_MCP_USER_IDS = lista;
      assert.equal((await handleAdminMcpRequest(bearer(token), deps)).status, 403, caso);
    }
  });

  it("habilitado: initialize responde 200 con serverInfo ComprameLaFoto Admin", async () => {
    const { deps, token } = await setup();
    const res = await handleAdminMcpRequest(bearer(token), deps);
    assert.equal(res.status, 200);
    const json = (await res.json()) as { result: { serverInfo: { name: string } } };
    assert.equal(json.result.serverInfo.name, "ComprameLaFoto Admin");
  });

  it("quitarlo de la lista o bloquearlo después de conectarse corta el pedido siguiente", async () => {
    const { deps, token, row } = await setup();
    assert.equal((await handleAdminMcpRequest(bearer(token), deps)).status, 200);
    process.env.CLF_ADMIN_MCP_USER_IDS = "2";
    assert.equal((await handleAdminMcpRequest(bearer(token), deps)).status, 403);
    process.env.CLF_ADMIN_MCP_USER_IDS = "1";
    row.isBlocked = true;
    assert.equal((await handleAdminMcpRequest(bearer(token), deps)).status, 403);
  });

  it("GET y DELETE responden 405; OPTIONS 204 con CORS", () => {
    assert.equal(handleAdminMcpMethodNotAllowed().status, 405);
    const pre = handleAdminMcpPreflight();
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get("access-control-allow-origin"), "*");
  });
});
