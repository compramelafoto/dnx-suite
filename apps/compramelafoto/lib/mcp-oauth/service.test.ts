import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createOAuthService } from "./service";
import { createMemoryOAuthStore } from "./memory-store";
import { isAllowedRedirectUri, verifyPkceS256 } from "./pkce";
import { isOAuthError, type TokenResponse } from "./types";

const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

function setup() {
  let t = new Date("2026-12-15T12:00:00Z").getTime();
  const mem = createMemoryOAuthStore();
  const service = createOAuthService(mem.store, () => new Date(t));
  return { mem, service, advance: (s: number) => (t += s * 1000) };
}

async function newClient(service: ReturnType<typeof setup>["service"]) {
  const c = await service.registerClient({ client_name: "Claude", redirect_uris: [REDIRECT] });
  assert.ok(!isOAuthError(c));
  return c.client_id;
}

async function issue(
  service: ReturnType<typeof setup>["service"],
  args: Parameters<ReturnType<typeof setup>["service"]["issueCode"]>[0],
): Promise<string> {
  const res = await service.issueCode(args);
  assert.ok(typeof res === "string");
  return res;
}

async function getTokens(s: ReturnType<typeof setup>): Promise<{ clientId: string; tokens: TokenResponse }> {
  const clientId = await newClient(s.service);
  const code = await issue(s.service, {
    clientId, userId: 7, redirectUri: REDIRECT, codeChallenge: CHALLENGE, scope: "clf.read",
  });
  const res = await s.service.exchangeCode({ code, clientId, redirectUri: REDIRECT, codeVerifier: VERIFIER });
  assert.ok(!isOAuthError(res));
  return { clientId, tokens: res };
}

describe("pkce", () => {
  it("verifica el par de ejemplo de la RFC 7636", () => {
    assert.equal(verifyPkceS256(VERIFIER, CHALLENGE), true);
    assert.equal(verifyPkceS256("otro-verificador", CHALLENGE), false);
    assert.equal(createHash("sha256").update(VERIFIER).digest("base64url"), CHALLENGE);
  });
  it("redirect_uri: https y localhost sí; javascript, http remoto y fragmento no", () => {
    assert.equal(isAllowedRedirectUri(REDIRECT), true);
    assert.equal(isAllowedRedirectUri("http://localhost:3000/cb"), true);
    assert.equal(isAllowedRedirectUri("http://127.0.0.1/cb"), true);
    assert.equal(isAllowedRedirectUri("http://example.com/cb"), false);
    assert.equal(isAllowedRedirectUri("javascript:alert(1)"), false);
    assert.equal(isAllowedRedirectUri("https://claude.ai/cb#x"), false);
    assert.equal(isAllowedRedirectUri("no es url"), false);
  });
});

describe("registerClient", () => {
  it("rechaza redirect_uris inválidas con invalid_request", async () => {
    const { service } = setup();
    const res = await service.registerClient({ client_name: "x", redirect_uris: ["javascript:alert(1)"] });
    assert.ok(isOAuthError(res));
    assert.equal(res.error, "invalid_request");
  });
  it("registra un cliente válido", async () => {
    const { service } = setup();
    const res = await service.registerClient({ client_name: "Claude", redirect_uris: [REDIRECT] });
    assert.ok(!isOAuthError(res));
    assert.equal(res.client_name, "Claude");
    assert.deepEqual(res.redirect_uris, [REDIRECT]);
  });
});

describe("issueCode", () => {
  it("rechaza cliente desconocido y redirect_uri no registrada", async () => {
    const { service } = setup();
    const clientId = await newClient(service);
    const base = { userId: 7, codeChallenge: CHALLENGE, scope: "clf.read" };
    const unknown = await service.issueCode({ ...base, clientId: "no-existe", redirectUri: REDIRECT });
    assert.ok(isOAuthError(unknown));
    assert.equal(unknown.error, "invalid_client");
    const foreign = await service.issueCode({ ...base, clientId, redirectUri: "https://malo.example/cb" });
    assert.ok(isOAuthError(foreign));
    assert.equal(foreign.error, "invalid_request");
  });
  it("exige code_challenge no vacío", async () => {
    const { service } = setup();
    const clientId = await newClient(service);
    const res = await service.issueCode({
      clientId, userId: 7, redirectUri: REDIRECT, codeChallenge: "", scope: "clf.read",
    });
    assert.ok(isOAuthError(res));
    assert.equal(res.error, "invalid_request");
  });
});

describe("exchangeCode", () => {
  it("devuelve tokens con expires_in 3600 y el código sirve una sola vez", async () => {
    const s = setup();
    const clientId = await newClient(s.service);
    const code = await issue(s.service, {
      clientId, userId: 7, redirectUri: REDIRECT, codeChallenge: CHALLENGE, scope: "clf.read",
    });
    const args = { code, clientId, redirectUri: REDIRECT, codeVerifier: VERIFIER };
    const first = await s.service.exchangeCode(args);
    assert.ok(!isOAuthError(first));
    assert.equal(first.expires_in, 3600);
    assert.equal(first.token_type, "Bearer");
    assert.equal(first.scope, "clf.read");
    const second = await s.service.exchangeCode(args);
    assert.ok(isOAuthError(second));
    assert.equal(second.error, "invalid_grant");
  });
  it("redirectUri distinto → invalid_grant", async () => {
    const s = setup();
    const clientId = await newClient(s.service);
    const code = await issue(s.service, {
      clientId, userId: 7, redirectUri: REDIRECT, codeChallenge: CHALLENGE, scope: "clf.read",
    });
    const res = await s.service.exchangeCode({
      code, clientId, redirectUri: "https://otro.example/cb", codeVerifier: VERIFIER,
    });
    assert.ok(isOAuthError(res));
    assert.equal(res.error, "invalid_grant");
  });
  it("verificador equivocado → invalid_grant", async () => {
    const s = setup();
    const clientId = await newClient(s.service);
    const code = await issue(s.service, {
      clientId, userId: 7, redirectUri: REDIRECT, codeChallenge: CHALLENGE, scope: "clf.read",
    });
    const res = await s.service.exchangeCode({ code, clientId, redirectUri: REDIRECT, codeVerifier: "mal" });
    assert.ok(isOAuthError(res));
    assert.equal(res.error, "invalid_grant");
  });
  it("código vencido (10 min y 1 s) → invalid_grant", async () => {
    const s = setup();
    const clientId = await newClient(s.service);
    const code = await issue(s.service, {
      clientId, userId: 7, redirectUri: REDIRECT, codeChallenge: CHALLENGE, scope: "clf.read",
    });
    s.advance(601);
    const res = await s.service.exchangeCode({ code, clientId, redirectUri: REDIRECT, codeVerifier: VERIFIER });
    assert.ok(isOAuthError(res));
    assert.equal(res.error, "invalid_grant");
  });
  it("cliente distinto del emitido → invalid_grant", async () => {
    const s = setup();
    const clientId = await newClient(s.service);
    const code = await issue(s.service, {
      clientId, userId: 7, redirectUri: REDIRECT, codeChallenge: CHALLENGE, scope: "clf.read",
    });
    const res = await s.service.exchangeCode({
      code, clientId: "otro", redirectUri: REDIRECT, codeVerifier: VERIFIER,
    });
    assert.ok(isOAuthError(res));
    assert.equal(res.error, "invalid_grant");
  });
});

describe("refresh / resolveAccessToken / revoke", () => {
  it("refresh rota: el viejo de actualización falla y el de acceso viejo da null", async () => {
    const s = setup();
    const { clientId, tokens } = await getTokens(s);
    const next = await s.service.refresh({ refreshToken: tokens.refresh_token, clientId });
    assert.ok(!isOAuthError(next));
    assert.notEqual(next.refresh_token, tokens.refresh_token);
    const again = await s.service.refresh({ refreshToken: tokens.refresh_token, clientId });
    assert.ok(isOAuthError(again));
    assert.equal(again.error, "invalid_grant");
    assert.equal(await s.service.resolveAccessToken(tokens.access_token), null);
    assert.deepEqual(
      (await s.service.resolveAccessToken(next.access_token))?.userId,
      7,
    );
  });
  it("refresh con otro cliente o vencido (30 días) falla", async () => {
    const s = setup();
    const { clientId, tokens } = await getTokens(s);
    const other = await s.service.refresh({ refreshToken: tokens.refresh_token, clientId: "otro" });
    assert.ok(isOAuthError(other));
    s.advance(30 * 24 * 3600 + 1);
    const late = await s.service.refresh({ refreshToken: tokens.refresh_token, clientId });
    assert.ok(isOAuthError(late));
    assert.equal(late.error, "invalid_grant");
  });
  it("resolveAccessToken: vale, y da null tras revoke o pasados 3601 s", async () => {
    const s = setup();
    const { tokens } = await getTokens(s);
    const ok = await s.service.resolveAccessToken(tokens.access_token);
    assert.equal(ok?.userId, 7);
    await s.service.revoke(ok!.tokenId, 999); // otro usuario: no revoca
    assert.ok(await s.service.resolveAccessToken(tokens.access_token));
    await s.service.revoke(ok!.tokenId, 7);
    assert.equal(await s.service.resolveAccessToken(tokens.access_token), null);

    const s2 = setup();
    const t2 = await getTokens(s2);
    s2.advance(3601);
    assert.equal(await s2.service.resolveAccessToken(t2.tokens.access_token), null);
  });
  it("token desconocido o vacío → null", async () => {
    const { service } = setup();
    assert.equal(await service.resolveAccessToken("nada"), null);
    assert.equal(await service.resolveAccessToken(""), null);
  });
  it("el store nunca guarda tokens ni códigos en crudo", async () => {
    const s = setup();
    const clientId = await newClient(s.service);
    const code = await issue(s.service, {
      clientId, userId: 7, redirectUri: REDIRECT, codeChallenge: CHALLENGE, scope: "clf.read",
    });
    const tokens = (await s.service.exchangeCode({
      code, clientId, redirectUri: REDIRECT, codeVerifier: VERIFIER,
    })) as TokenResponse;
    const stored = JSON.stringify(s.mem.dump());
    for (const raw of [tokens.access_token, tokens.refresh_token, code]) {
      assert.equal(stored.includes(raw), false);
    }
  });
});

describe("listConnections", () => {
  async function connect(s: ReturnType<typeof setup>, userId: number, name = "Claude") {
    const c = await s.service.registerClient({ client_name: name, redirect_uris: [REDIRECT] });
    assert.ok(!isOAuthError(c));
    const code = await issue(s.service, {
      clientId: c.client_id, userId, redirectUri: REDIRECT, codeChallenge: CHALLENGE, scope: "clf.read",
    });
    const res = await s.service.exchangeCode({
      code, clientId: c.client_id, redirectUri: REDIRECT, codeVerifier: VERIFIER,
    });
    assert.ok(!isOAuthError(res));
    return res;
  }

  it("lista sólo las conexiones del usuario, con el nombre del cliente", async () => {
    const s = setup();
    await connect(s, 7);
    await connect(s, 8, "Otro cliente");
    const mias = await s.service.listConnections(7);
    assert.equal(mias.length, 1);
    assert.equal(mias[0].clientName, "Claude");
    assert.equal(mias[0].lastUsedAt, null);
    assert.deepEqual(Object.keys(mias[0]).sort(), ["clientName", "createdAt", "lastUsedAt", "tokenId"]);
    assert.equal((await s.service.listConnections(8))[0].clientName, "Otro cliente");
    assert.deepEqual(await s.service.listConnections(999), []);
  });

  it("no incluye tokens revocados; el acceso vencido con actualización vigente sí cuenta", async () => {
    const s = setup();
    await connect(s, 7);
    const [{ tokenId }] = await s.service.listConnections(7);
    s.advance(3601); // el token de acceso venció, el de actualización no
    assert.equal((await s.service.listConnections(7)).length, 1);
    await s.service.revoke(tokenId, 7);
    assert.deepEqual(await s.service.listConnections(7), []);
  });

  it("no incluye conexiones con el token de actualización vencido", async () => {
    const s = setup();
    await connect(s, 7);
    s.advance(30 * 24 * 3600 + 1);
    assert.deepEqual(await s.service.listConnections(7), []);
  });

  it("lista cada reconexión, la más nueva primero", async () => {
    const s = setup();
    await connect(s, 7, "Claude");
    await connect(s, 7, "Claude Desktop");
    const lista = await s.service.listConnections(7);
    assert.deepEqual(lista.map((c) => c.clientName), ["Claude Desktop", "Claude"]);
  });

  it("revoke con el userId de otro usuario no revoca nada", async () => {
    const s = setup();
    await connect(s, 7);
    const [{ tokenId }] = await s.service.listConnections(7);
    await s.service.revoke(tokenId, 8);
    assert.equal((await s.service.listConnections(7)).length, 1);
  });
});
