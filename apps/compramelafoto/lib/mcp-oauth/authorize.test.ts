import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isClaudeRedirectHost, buildClientRedirect, buildSignupUrl, decideAuthorize, signupSourceFromOrigen } from "./authorize";

const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const client = { name: "Claude", redirectUris: [REDIRECT] };

function params(extra: Record<string, string | null> = {}): URLSearchParams {
  const base: Record<string, string> = {
    response_type: "code",
    client_id: "cli_1",
    redirect_uri: REDIRECT,
    state: "est-1",
    code_challenge: "abc",
    code_challenge_method: "S256",
  };
  for (const [k, v] of Object.entries(extra)) {
    if (v === null) delete base[k];
    else base[k] = v;
  }
  return new URLSearchParams(base);
}

const user = (role: string) => ({ id: 7, role }) as never;

describe("decideAuthorize", () => {
  it("client_id desconocido: invalid", () => {
    assert.equal(decideAuthorize(params(), user("PHOTOGRAPHER"), null).kind, "invalid");
  });

  it("redirect_uri no registrada: invalid", () => {
    const d = decideAuthorize(params({ redirect_uri: "https://evil.example/cb" }), user("PHOTOGRAPHER"), client);
    assert.equal(d.kind, "invalid");
  });

  it("code_challenge_method distinto de S256: invalid", () => {
    assert.equal(
      decideAuthorize(params({ code_challenge_method: "plain" }), user("PHOTOGRAPHER"), client).kind,
      "invalid",
    );
  });

  it("falta code_challenge, response_type incorrecto o scope ajeno: invalid", () => {
    assert.equal(decideAuthorize(params({ code_challenge: null }), user("PHOTOGRAPHER"), client).kind, "invalid");
    assert.equal(decideAuthorize(params({ response_type: "token" }), user("PHOTOGRAPHER"), client).kind, "invalid");
    assert.equal(decideAuthorize(params({ scope: "admin" }), user("PHOTOGRAPHER"), client).kind, "invalid");
  });

  it("sin usuario: login conservando todos los parámetros", () => {
    const p = params();
    const d = decideAuthorize(p, null, client);
    assert.equal(d.kind, "login");
    if (d.kind !== "login") return;
    assert.ok(d.loginUrl.startsWith("/login?redirect=%2Fconectar%2Fclaude%3F"));
    const back = decodeURIComponent(d.loginUrl.slice("/login?redirect=".length));
    const q = new URLSearchParams(back.split("?")[1]);
    for (const [k, v] of p) assert.equal(q.get(k), v);
  });

  it("CUSTOMER: wrong_role", () => {
    assert.equal(decideAuthorize(params(), user("CUSTOMER"), client).kind, "wrong_role");
  });

  it("PHOTOGRAPHER y LAB_PHOTOGRAPHER: consent con los datos del pedido", () => {
    for (const role of ["PHOTOGRAPHER", "LAB_PHOTOGRAPHER"]) {
      const d = decideAuthorize(params(), user(role), client);
      assert.deepEqual(d, {
        kind: "consent",
        clientName: "Claude",
        redirectUri: REDIRECT,
        state: "est-1",
        codeChallenge: "abc",
        scope: "clf.read",
      });
    }
  });

  it("state ausente: consent con state vacío", () => {
    const d = decideAuthorize(params({ state: null }), user("PHOTOGRAPHER"), client);
    assert.equal(d.kind, "consent");
    if (d.kind === "consent") assert.equal(d.state, "");
  });
});

describe("buildSignupUrl", () => {
  it("lleva a /registro como fotógrafo con origen=claude y vuelve a la misma URL", () => {
    const p = params();
    const url = buildSignupUrl(p);
    const u = new URL(url, "https://x.test");
    assert.equal(u.pathname, "/registro");
    assert.equal(u.searchParams.get("tipo"), "PHOTOGRAPHER");
    assert.equal(u.searchParams.get("origen"), "claude");
    assert.equal(u.searchParams.get("redirect"), `/conectar/claude?${p.toString()}`);
  });
});

describe("signupSourceFromOrigen", () => {
  it("sólo 'claude' da claude_connector", () => {
    assert.equal(signupSourceFromOrigen("claude"), "claude_connector");
    assert.equal(signupSourceFromOrigen("otro"), null);
    assert.equal(signupSourceFromOrigen(""), null);
    assert.equal(signupSourceFromOrigen(null), null);
  });
});

describe("buildClientRedirect", () => {
  it("agrega code y state conservando la query existente", () => {
    const url = new URL(buildClientRedirect("https://claude.ai/cb?x=1", { code: "C0D" }, "S"));
    assert.equal(url.searchParams.get("x"), "1");
    assert.equal(url.searchParams.get("code"), "C0D");
    assert.equal(url.searchParams.get("state"), "S");
  });
  it("sin state no lo agrega; con error manda error", () => {
    const url = new URL(buildClientRedirect("https://claude.ai/cb", { error: "access_denied" }, ""));
    assert.equal(url.searchParams.get("error"), "access_denied");
    assert.equal(url.searchParams.has("state"), false);
  });
});

describe("isClaudeRedirectHost", () => {
  it("acepta claude.ai, claude.com y subdominios", () => {
    assert.equal(isClaudeRedirectHost("https://claude.ai/api/mcp/auth_callback"), true);
    assert.equal(isClaudeRedirectHost("https://www.claude.com/cb"), true);
  });
  it("rechaza parecidos, otros esquemas y basura", () => {
    assert.equal(isClaudeRedirectHost("https://evilclaude.ai/cb"), false);
    assert.equal(isClaudeRedirectHost("https://claude.ai.evil.com/cb"), false);
    assert.equal(isClaudeRedirectHost("http://claude.ai/cb"), false);
    assert.equal(isClaudeRedirectHost("no es una url"), false);
  });
});
