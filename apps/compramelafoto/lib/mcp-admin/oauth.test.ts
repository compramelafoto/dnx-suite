import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createMemoryOAuthStore } from "@/lib/mcp-oauth/memory-store";
import { createOAuthService } from "@/lib/mcp-oauth/service";
import { isOAuthError, type OAuthError, type TokenResponse } from "@/lib/mcp-oauth/types";
import { ADMIN_TOKEN_PREFIX, createAdminOAuthService } from "./oauth";

const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

async function setup() {
  let t = new Date("2026-12-22T12:00:00Z").getTime();
  const now = () => new Date(t);
  const mem = createMemoryOAuthStore();
  const admin = createAdminOAuthService(mem.store, now);
  const fotografos = createOAuthService(mem.store, now);
  const c = await admin.registerClient({ client_name: "Claude", redirect_uris: [REDIRECT] });
  assert.ok(!isOAuthError(c));
  const clientId = c.client_id;
  const datos = { clientId, userId: 1, redirectUri: REDIRECT, codeChallenge: CHALLENGE };
  const canje = (code: string) => ({ code, clientId, redirectUri: REDIRECT, codeVerifier: VERIFIER });
  const codigo = async () => {
    const code = await admin.issueCode(datos);
    assert.ok(typeof code === "string");
    return code;
  };
  const codigoFotografo = async (scope: string) => {
    const code = await fotografos.issueCode({ ...datos, scope });
    assert.ok(typeof code === "string");
    return code;
  };
  return { mem, admin, fotografos, clientId, canje, codigo, codigoFotografo, advance: (s: number) => (t += s * 1000) };
}

function ok(res: TokenResponse | OAuthError): TokenResponse {
  assert.ok(!isOAuthError(res));
  return res;
}

function invalidGrant(res: TokenResponse | OAuthError) {
  assert.ok(isOAuthError(res));
  assert.equal(res.error, "invalid_grant");
}

describe("conexión de admin", () => {
  it("emite un par clfa_ con alcance clf.admin que sirve para entrar", async () => {
    const s = await setup();
    const par = ok(await s.admin.exchangeCode(s.canje(await s.codigo())));
    assert.ok(par.access_token.startsWith(ADMIN_TOKEN_PREFIX));
    assert.ok(par.refresh_token.startsWith("clfa_"));
    assert.equal(par.scope, "clf.admin");
    assert.equal(par.expires_in, 3600);
    const quien = await s.admin.resolveAccessToken(par.access_token);
    assert.equal(quien?.userId, 1);
    assert.equal(quien?.tokenId, s.mem.dump().tokens[0]!.id);
    const guardado = JSON.stringify(s.mem.dump());
    assert.ok(!guardado.includes(par.access_token.slice(ADMIN_TOKEN_PREFIX.length)));
  });
  it("sacarle o cambiarle el prefijo a un token lo deja sin efecto", async () => {
    const s = await setup();
    const par = ok(await s.admin.exchangeCode(s.canje(await s.codigo())));
    const pelado = par.access_token.slice(ADMIN_TOKEN_PREFIX.length);
    assert.equal(await s.admin.resolveAccessToken(pelado), null);
    assert.equal(await s.fotografos.resolveAccessToken(pelado), null);
  });
  it("refresh rota el par y el viejo deja de servir", async () => {
    const s = await setup();
    const viejo = ok(await s.admin.exchangeCode(s.canje(await s.codigo())));
    const args = { refreshToken: viejo.refresh_token, clientId: s.clientId };
    const nuevo = ok(await s.admin.refresh(args));
    assert.ok(nuevo.access_token.startsWith("clfa_") && nuevo.refresh_token.startsWith("clfa_"));
    assert.notEqual(nuevo.access_token, viejo.access_token);
    assert.equal(await s.admin.resolveAccessToken(viejo.access_token), null);
    invalidGrant(await s.admin.refresh(args));
    assert.equal((await s.admin.resolveAccessToken(nuevo.access_token))?.userId, 1);
  });
  it("vencimientos: acceso 1 hora, renovación 30 días, código 10 minutos", async () => {
    const s = await setup();
    const par = ok(await s.admin.exchangeCode(s.canje(await s.codigo())));
    s.advance(3601);
    assert.equal(await s.admin.resolveAccessToken(par.access_token), null);
    s.advance(30 * 24 * 3600);
    invalidGrant(await s.admin.refresh({ refreshToken: par.refresh_token, clientId: s.clientId }));
    const code = await s.codigo();
    s.advance(601);
    invalidGrant(await s.admin.exchangeCode(s.canje(code)));
  });
  it("PKCE, cliente o redirect_uri que no coinciden → invalid_grant", async () => {
    const s = await setup();
    invalidGrant(await s.admin.exchangeCode({ ...s.canje(await s.codigo()), codeVerifier: "mal" }));
    invalidGrant(await s.admin.exchangeCode({ ...s.canje(await s.codigo()), clientId: "otro" }));
    invalidGrant(await s.admin.exchangeCode({ ...s.canje(await s.codigo()), redirectUri: "https://otro.example/cb" }));
  });
  it("el código sirve una sola vez", async () => {
    const s = await setup();
    const args = s.canje(await s.codigo());
    ok(await s.admin.exchangeCode(args));
    invalidGrant(await s.admin.exchangeCode(args));
  });
  it("un cliente ajeno no puede renovar el par", async () => {
    const s = await setup();
    const par = ok(await s.admin.exchangeCode(s.canje(await s.codigo())));
    invalidGrant(await s.admin.refresh({ refreshToken: par.refresh_token, clientId: "otro" }));
  });
});

describe("aislamiento con el conector de fotógrafos", () => {
  it("un código con alcance de fotógrafo no da un token de admin", async () => {
    const s = await setup();
    for (const scope of ["clf.read", "clf.read clf.write"]) {
      invalidGrant(await s.admin.exchangeCode(s.canje(await s.codigoFotografo(scope))));
    }
    assert.equal(s.mem.dump().tokens.length, 0);
  });
  it("un token de fotógrafo, de lectura o de escritura, no entra ni se renueva acá", async () => {
    const s = await setup();
    for (const scope of ["clf.read", "clf.read clf.write"]) {
      const par = ok(await s.fotografos.exchangeCode(s.canje(await s.codigoFotografo(scope))));
      assert.equal(await s.admin.resolveAccessToken(par.access_token), null);
      invalidGrant(await s.admin.refresh({ refreshToken: par.refresh_token, clientId: s.clientId }));
      // El rechazo no lo revoca: en su propio conector sigue sirviendo.
      assert.ok(await s.fotografos.resolveAccessToken(par.access_token));
    }
  });
  it("ponerle clfa_ adelante a un token de fotógrafo no lo convierte en uno de admin", async () => {
    const s = await setup();
    const par = ok(await s.fotografos.exchangeCode(s.canje(await s.codigoFotografo("clf.read clf.write"))));
    assert.equal(await s.admin.resolveAccessToken(`${ADMIN_TOKEN_PREFIX}${par.access_token}`), null);
    invalidGrant(await s.admin.refresh({ refreshToken: `${ADMIN_TOKEN_PREFIX}${par.refresh_token}`, clientId: s.clientId }));
  });
});
