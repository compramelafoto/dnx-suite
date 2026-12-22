import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { ADMIN_AUTHORIZE_PATH, decideAdminAuthorize } from "./authorize";

const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const CLIENT = { name: "Claude", redirectUris: [REDIRECT] };
const ADMIN = { id: 1, role: "ADMIN" } as const;
const previa = process.env.CLF_ADMIN_MCP_USER_IDS;

beforeEach(() => {
  process.env.CLF_ADMIN_MCP_USER_IDS = "1";
});
afterEach(() => {
  if (previa === undefined) delete process.env.CLF_ADMIN_MCP_USER_IDS;
  else process.env.CLF_ADMIN_MCP_USER_IDS = previa;
});

function params(extra: Record<string, string> = {}) {
  return new URLSearchParams({
    client_id: "c1",
    redirect_uri: REDIRECT,
    response_type: "code",
    code_challenge: "abc",
    code_challenge_method: "S256",
    state: "xyz",
    ...extra,
  });
}

describe("decideAdminAuthorize", () => {
  it("habilitado y sin alcance → consent con clf.admin", () => {
    assert.deepEqual(decideAdminAuthorize(params(), ADMIN, CLIENT), {
      kind: "consent",
      clientName: "Claude",
      redirectUri: REDIRECT,
      state: "xyz",
      codeChallenge: "abc",
      scope: "clf.admin",
    });
  });
  it("alcance clf.admin → consent", () => {
    assert.equal(decideAdminAuthorize(params({ scope: "clf.admin" }), ADMIN, CLIENT).kind, "consent");
  });
  it("otro alcance → invalid", () => {
    for (const scope of ["clf.read", "clf.write", "clf.admin clf.read", "cualquiera"]) {
      assert.equal(decideAdminAuthorize(params({ scope }), ADMIN, CLIENT).kind, "invalid", scope);
    }
  });
  it("sin sesión → login que vuelve a esta pantalla", () => {
    const p = params();
    const d = decideAdminAuthorize(p, null, CLIENT);
    assert.equal(ADMIN_AUTHORIZE_PATH, "/conectar/claude-admin");
    assert.deepEqual(d, {
      kind: "login",
      loginUrl: `/login?redirect=${encodeURIComponent(`/conectar/claude-admin?${p.toString()}`)}`,
    });
  });
  it("no habilitado → wrong_role", () => {
    assert.equal(decideAdminAuthorize(params(), { id: 2, role: "ADMIN" }, CLIENT).kind, "wrong_role");
    assert.equal(decideAdminAuthorize(params(), { id: 1, role: "PHOTOGRAPHER" }, CLIENT).kind, "wrong_role");
  });
  it("cliente desconocido, redirect_uri ajena o sin PKCE → invalid", () => {
    assert.equal(decideAdminAuthorize(params(), ADMIN, null).kind, "invalid");
    assert.equal(decideAdminAuthorize(params({ redirect_uri: "https://malo.example/cb" }), ADMIN, CLIENT).kind, "invalid");
    assert.equal(decideAdminAuthorize(params({ response_type: "token" }), ADMIN, CLIENT).kind, "invalid");
    assert.equal(decideAdminAuthorize(params({ code_challenge_method: "plain" }), ADMIN, CLIENT).kind, "invalid");
    assert.equal(decideAdminAuthorize(params({ code_challenge: "" }), ADMIN, CLIENT).kind, "invalid");
  });
  it("destino registrado que no es de Claude → invalid, aunque sea admin habilitado", () => {
    for (const uri of ["https://evil.test/cb", "http://claude.ai/api/mcp/auth_callback", "https://claude.ai.evil.test/cb"]) {
      const d = decideAdminAuthorize(params({ redirect_uri: uri }), ADMIN, { name: "Claude", redirectUris: [uri] });
      assert.deepEqual(d, { kind: "invalid", message: "Este conector sólo se puede usar desde Claude." }, uri);
    }
  });
});
