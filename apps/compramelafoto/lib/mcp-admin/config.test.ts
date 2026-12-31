import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ADMIN_SCOPE,
  adminAuthorizationServerMetadata,
  adminIssuer,
  adminPreflight,
  adminProtectedResourceMetadata,
  adminUserIds,
  isAdminMcpEnabled,
  puedeUsarAdmin,
} from "./config";

const VARS = ["APP_URL", "CLF_MCP_ENABLED", "CLF_ADMIN_MCP_ENABLED", "CLF_ADMIN_MCP_USER_IDS"] as const;
const previas = new Map(VARS.map((v) => [v, process.env[v]]));

beforeEach(() => {
  for (const v of VARS) delete process.env[v];
  process.env.APP_URL = "https://clf.test/";
});
afterEach(() => {
  for (const [v, valor] of previas) {
    if (valor === undefined) delete process.env[v];
    else process.env[v] = valor;
  }
});

describe("interruptor", () => {
  it("sólo se enciende con CLF_ADMIN_MCP_ENABLED=\"1\", sin importar el de fotógrafos", () => {
    process.env.CLF_MCP_ENABLED = "1";
    assert.equal(isAdminMcpEnabled(), false);
    assert.equal(adminPreflight().status, 404);
    process.env.CLF_ADMIN_MCP_ENABLED = "1";
    assert.equal(isAdminMcpEnabled(), true);
    assert.equal(adminPreflight().status, 204);
  });
});

describe("acceso", () => {
  it("lee los ids e ignora vacíos y no numéricos", () => {
    process.env.CLF_ADMIN_MCP_USER_IDS = "1, x,,521";
    assert.deepEqual([...adminUserIds()], [1, 521]);
  });
  it("lista vacía o sin definir: no entra nadie", () => {
    assert.equal(adminUserIds().size, 0);
    assert.equal(puedeUsarAdmin({ id: 1, role: "ADMIN" }), false);
    process.env.CLF_ADMIN_MCP_USER_IDS = "";
    assert.equal(adminUserIds().size, 0);
  });
  it("exige rol de admin y además estar en la lista", () => {
    process.env.CLF_ADMIN_MCP_USER_IDS = "1,521";
    assert.equal(puedeUsarAdmin({ id: 1, role: "ADMIN" }), true);
    assert.equal(puedeUsarAdmin({ id: 521, role: "SUPER_ADMIN" }), true);
    assert.equal(puedeUsarAdmin({ id: 2, role: "ADMIN" }), false);
    assert.equal(puedeUsarAdmin({ id: 1, role: "PHOTOGRAPHER" }), false);
    assert.equal(puedeUsarAdmin(null), false);
  });
});

describe("metadatos", () => {
  it("el emisor cuelga de /api/mcp-admin", () => {
    assert.equal(adminIssuer(), "https://clf.test/api/mcp-admin");
  });
  it("servidor de autorización", () => {
    assert.deepEqual(adminAuthorizationServerMetadata(), {
      issuer: "https://clf.test/api/mcp-admin",
      authorization_endpoint: "https://clf.test/conectar/claude-admin",
      token_endpoint: "https://clf.test/api/mcp-admin/oauth/token",
      registration_endpoint: "https://clf.test/api/mcp-admin/oauth/register",
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: [ADMIN_SCOPE],
    });
    assert.equal(ADMIN_SCOPE, "clf.admin");
  });
  it("recurso protegido", () => {
    assert.deepEqual(adminProtectedResourceMetadata(), {
      resource: "https://clf.test/api/mcp-admin",
      authorization_servers: ["https://clf.test/api/mcp-admin"],
      scopes_supported: ["clf.admin"],
    });
  });
});
