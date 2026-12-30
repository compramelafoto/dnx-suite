import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn() }));
vi.mock("@/lib/workspace", () => ({ resolveActiveWorkspace: vi.fn() }));
vi.mock("@/lib/workspace-role", () => ({ resolveWorkspaceRole: vi.fn() }));

const O = await import("./oauth");
const { decidir, regreso } = await import("./autorizar");
const { cargarPersona } = await import("./persona");
const { ALCANCE } = await import("./config");
const registrar = await import("@/app/api/mcp/oauth/register/route");
const token = await import("@/app/api/mcp/oauth/token/route");
const meta = await import("@/app/.well-known/oauth-authorization-server/api/mcp/route");
const recurso = await import("@/app/.well-known/oauth-protected-resource/api/mcp/route");
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- la base en memoria tipa el cliente como mapa suelto
const P = B.prisma as Record<string, any>;

const VUELTA = "https://claude.ai/api/mcp/auth_callback";
const AHORA = new Date("2026-12-28T18:00:00.000Z");
const luego = (s: number) => new Date(AHORA.getTime() + s * 1000);
const VERIFIER = "v".repeat(50);
const CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url");

async function cliente(): Promise<string> {
  const c = await O.registrarCliente({ nombre: "Claude", redirectUris: [VUELTA] });
  if (O.esErrorOAuth(c)) throw new Error(c.error);
  return c.client_id;
}
async function codigo(clientId: string) {
  return O.emitirCodigo({ clientId, userId: 4, redirectUri: VUELTA, codeChallenge: CHALLENGE }, AHORA);
}
async function tokens() {
  const clientId = await cliente();
  const t = await O.canjearCodigo({ code: await codigo(clientId), clientId, redirectUri: VUELTA, codeVerifier: VERIFIER }, AHORA);
  if (O.esErrorOAuth(t)) throw new Error(t.error);
  return { clientId, ...t };
}

beforeEach(async () => {
  B.vaciar();
  vi.stubEnv("FOTOFFICE_MCP_ENABLED", "1");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://fo.test/");
  for (const [id, role] of [[4, "WORKSPACE_OWNER"], [995, "STAFF"]] as const) {
    B.agregar("user", { id, name: "x", email: `${id}@x.com`, isBlocked: false });
    await P.workspaceMembership.create({ data: { workspaceId: "w1", userId: id, role } });
  }
  await P.fotofficeVigiaAjustes.create({ data: { workspaceId: "w1", cuentasPropias: [4, 2] } });
});
afterEach(() => vi.unstubAllEnvs());

describe("código y tokens", () => {
  it("canjea con PKCE, con el prefijo propio, y en la base no queda ningún valor en claro", async () => {
    const t = await tokens();
    expect(t.access_token.startsWith("ffo_")).toBe(true);
    expect(t.scope).toBe("fotoffice.estudio");
    expect(await O.leerAcceso(t.access_token, AHORA)).toMatchObject({ userId: 4 });
    const guardado = JSON.stringify([B.datos.mcpOAuthToken, B.datos.mcpOAuthCode]);
    expect(guardado).not.toContain(t.access_token);
    expect(guardado).not.toContain(t.refresh_token);
  });
  it("el código vale una sola vez, también si dos lo usan a la vez", async () => {
    const clientId = await cliente();
    const p = { code: await codigo(clientId), clientId, redirectUri: VUELTA, codeVerifier: VERIFIER };
    const r = await Promise.all([O.canjearCodigo(p, AHORA), O.canjearCodigo(p, AHORA)]);
    expect(r.filter((x) => !O.esErrorOAuth(x))).toHaveLength(1);
  });
  it.each([
    ["otro verificador", { codeVerifier: "otro" }, 0],
    ["otra vuelta", { redirectUri: "https://claude.ai/otra" }, 0],
    ["otro cliente", { clientId: "x" }, 0],
    ["vencido", {}, 601],
  ])("rechaza %s y el código queda quemado", async (_n, cambio, s) => {
    const clientId = await cliente();
    const p = { code: await codigo(clientId), clientId, redirectUri: VUELTA, codeVerifier: VERIFIER };
    expect(O.esErrorOAuth(await O.canjearCodigo({ ...p, ...cambio }, luego(s)))).toBe(true);
    expect(O.esErrorOAuth(await O.canjearCodigo(p, AHORA))).toBe(true);
  });
  it("un código de otro conector no sirve ni se gasta", async () => {
    const clientId = await cliente();
    const code = await codigo(clientId);
    B.datos.mcpOAuthCode[0].scope = "clf.admin";
    expect(O.esErrorOAuth(await O.canjearCodigo({ code, clientId, redirectUri: VUELTA, codeVerifier: VERIFIER }, AHORA))).toBe(true);
    expect(B.datos.mcpOAuthCode[0].usedAt).toBeNull();
  });
  it("renovar rota el par: el viejo deja de servir", async () => {
    const t = await tokens();
    const n = await O.renovar({ refreshToken: t.refresh_token, clientId: t.clientId }, luego(4000));
    if (O.esErrorOAuth(n)) throw new Error("no renovó");
    expect(await O.leerAcceso(n.access_token, luego(4000))).not.toBeNull();
    expect(O.esErrorOAuth(await O.renovar({ refreshToken: t.refresh_token, clientId: t.clientId }, luego(4000)))).toBe(true);
    expect(await O.leerAcceso(t.access_token, AHORA)).toBeNull();
  });
  it("acceso vencido, sin prefijo o el de renovación: no entra", async () => {
    const t = await tokens();
    expect(await O.leerAcceso(t.access_token, luego(3601))).toBeNull();
    expect(await O.leerAcceso(t.access_token.slice(4), AHORA)).toBeNull();
    expect(await O.leerAcceso(t.refresh_token, AHORA)).toBeNull();
  });
});

describe("a dónde vuelve", () => {
  it("sólo a Claude", async () => {
    for (const u of ["https://claude.ai/x", "https://app.claude.com/x"]) expect(O.vuelveAClaude(u)).toBe(true);
    for (const u of ["http://claude.ai/x", "https://claude.ai.malo.com/x", "https://malo.com/claude.ai", "https://xclaude.ai/x", "https://claude.ai/x#y", "https://a:b@claude.ai/x", "javascript:alert(1)"]) {
      expect(O.vuelveAClaude(u)).toBe(false);
      expect(O.esErrorOAuth(await O.registrarCliente({ nombre: "x", redirectUris: [u] }))).toBe(true);
    }
  });
  it("lleva el código y el state", () => {
    expect(regreso(VUELTA, { code: "c1" }, "s1")).toBe(`${VUELTA}?code=c1&state=s1`);
  });
});

describe("decidir", () => {
  const C = { id: "cl", redirectUris: [VUELTA, "https://malo.com/x"] };
  const params = (p: Record<string, string> = {}) =>
    new URLSearchParams({ client_id: "cl", redirect_uri: VUELTA, response_type: "code", code_challenge: CHALLENGE, code_challenge_method: "S256", state: "s", scope: ALCANCE, ...p });
  it("con todo en orden pide permiso", () => {
    expect(decidir(params(), { habilitada: true }, C)).toEqual({ tipo: "consentir", clientId: "cl", redirectUri: VUELTA, state: "s", codeChallenge: CHALLENGE });
  });
  it("sin sesión, login; cuenta no habilitada, sin permiso", () => {
    expect(decidir(params(), null, C).tipo).toBe("login");
    expect(decidir(params(), { habilitada: false }, C).tipo).toBe("sin_permiso");
  });
  it.each([[{ code_challenge_method: "plain" }], [{ code_challenge: "" }], [{ redirect_uri: "https://malo.com/x" }], [{ redirect_uri: "https://claude.ai/otra" }], [{ response_type: "token" }], [{ scope: "clf.admin" }]])("rechaza %j", (p) => {
    expect(decidir(params(p as unknown as Record<string, string>), { habilitada: true }, C).tipo).toBe("invalida");
  });
  it("sin cliente registrado, no", () => {
    expect(decidir(params(), { habilitada: true }, null).tipo).toBe("invalida");
  });
});

describe("cargarPersona", () => {
  it("en la lista y dueño: entra, con el espacio de la configuración", async () => {
    expect(await cargarPersona(4)).toEqual({ userId: 4, workspaceId: "w1", cuentasPropias: [4, 2] });
  });
  it("fuera de la lista, sin rol o bloqueada: no", async () => {
    expect(await cargarPersona(995)).toBeNull();
    await P.fotofficeVigiaAjustes.update({ where: { workspaceId: "w1" }, data: { cuentasPropias: [4, 995] } });
    expect(await cargarPersona(995)).toBeNull();
    B.datos.user.find((u) => u.id === 4)!.isBlocked = true;
    expect(await cargarPersona(4)).toBeNull();
  });
});

describe("rutas", () => {
  const form = (p: Record<string, string>) => new Request("https://fo.test/api/mcp/oauth/token", { method: "POST", body: new URLSearchParams(p) });
  it("apagado: todo 404", async () => {
    vi.stubEnv("FOTOFFICE_MCP_ENABLED", "0");
    for (const r of [meta.GET(), recurso.GET(), meta.OPTIONS(), await token.POST(form({})), await registrar.POST(new Request("https://x", { method: "POST", body: "{}" }))]) expect(r.status).toBe(404);
  });
  it("los metadatos apuntan a las rutas que existen", async () => {
    expect(await meta.GET().json()).toMatchObject({ issuer: "https://fo.test/api/mcp", authorization_endpoint: "https://fo.test/conectar/claude", token_endpoint: "https://fo.test/api/mcp/oauth/token", registration_endpoint: "https://fo.test/api/mcp/oauth/register" });
    expect(await recurso.GET().json()).toMatchObject({ resource: "https://fo.test/api/mcp", authorization_servers: ["https://fo.test/api/mcp"] });
  });
  it("registro, canje y renovación por las rutas", async () => {
    const alta = await registrar.POST(new Request("https://x", { method: "POST", body: JSON.stringify({ client_name: "Claude", redirect_uris: [VUELTA] }) }));
    expect(alta.status).toBe(201);
    const { client_id } = (await alta.json()) as { client_id: string };
    const code = await O.emitirCodigo({ clientId: client_id, userId: 4, redirectUri: VUELTA, codeChallenge: CHALLENGE }, new Date());
    const r = await token.POST(form({ grant_type: "authorization_code", client_id, code, redirect_uri: VUELTA, code_verifier: VERIFIER }));
    expect(r.status).toBe(200);
    const { refresh_token } = (await r.json()) as { refresh_token: string };
    expect((await token.POST(form({ grant_type: "refresh_token", client_id, refresh_token }))).status).toBe(200);
    expect((await token.POST(form({ grant_type: "refresh_token", client_id, refresh_token }))).status).toBe(400);
    expect((await token.POST(form({ grant_type: "password" }))).status).toBe(400);
  });
});
