import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const registrar = vi.fn(async (_ws: string, _token: string, _aviso: { leadId: string }) => "CREADA" as string);
vi.mock("@/lib/meta-formularios/servidor", () => ({
  configuracionDeFormularios: () => {
    const token = process.env.META_FORMULARIOS_TOKEN;
    const workspaceId = process.env.META_FORMULARIOS_WORKSPACE_ID;
    return token && workspaceId ? { token, workspaceId } : null;
  },
  registrarFormulario: (ws: string, token: string, aviso: { leadId: string }) => registrar(ws, token, aviso),
}));

const { GET, POST } = await import("./route");

const SECRETO = "app-secret-de-prueba";
const TOKEN = "token-de-verificacion";
const firmar = (c: string, s = SECRETO) => `sha256=${createHmac("sha256", s).update(c).digest("hex")}`;
const post = (cuerpo: string, firma?: string | null) =>
  POST(new Request("http://x/api/webhooks/meta-formularios", {
    method: "POST", body: cuerpo, headers: firma === null ? {} : { "x-hub-signature-256": firma ?? firmar(cuerpo) },
  }));
const aviso = (...ids: string[]) => JSON.stringify({
  object: "page",
  entry: [{ id: "9", changes: ids.map((id) => ({ field: "leadgen", value: { leadgen_id: id, page_id: "9" } })) }],
});

beforeEach(() => {
  process.env.WHATSAPP_APP_SECRET = SECRETO;
  process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = TOKEN;
  process.env.META_FORMULARIOS_TOKEN = "tok";
  process.env.META_FORMULARIOS_WORKSPACE_ID = "w1";
  registrar.mockClear();
  registrar.mockImplementation(async () => "CREADA");
});
afterEach(() => {
  for (const v of ["WHATSAPP_APP_SECRET", "WHATSAPP_WEBHOOK_VERIFY_TOKEN", "META_FORMULARIOS_TOKEN", "META_FORMULARIOS_WORKSPACE_ID", "META_FORMULARIOS_VERIFY_TOKEN"]) delete process.env[v];
});

describe("GET con token de verificación propio", () => {
  it("si está META_FORMULARIOS_VERIFY_TOKEN, se usa ése y no el de WhatsApp", async () => {
    process.env.META_FORMULARIOS_VERIFY_TOKEN = "propio";
    const q = (t: string) => GET(new Request(`http://x/a?${new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": t, "hub.challenge": "7" })}`));
    expect(await (await q("propio")).text()).toBe("7");
    expect((await q(TOKEN)).status).toBe(403);
  });
});

describe("GET /api/webhooks/meta-formularios", () => {
  it("devuelve el challenge con el token correcto; 403 si no", async () => {
    const ok = await GET(new Request(`http://x/a?${new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": TOKEN, "hub.challenge": "42" })}`));
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("42");
    const mal = await GET(new Request(`http://x/a?${new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": "otro", "hub.challenge": "42" })}`));
    expect(mal.status).toBe(403);
  });
});

describe("POST /api/webhooks/meta-formularios", () => {
  it("sin configurar: 404 y no registra nada", async () => {
    delete process.env.META_FORMULARIOS_TOKEN;
    expect((await post(aviso("1"))).status).toBe(404);
    expect(registrar).not.toHaveBeenCalled();
  });
  it("firma inválida: 401", async () => {
    expect((await post(aviso("1"), firmar("otro"))).status).toBe(401);
    expect((await post(aviso("1"), null)).status).toBe(401);
    expect(registrar).not.toHaveBeenCalled();
  });
  it("registra cada formulario en la institución configurada", async () => {
    const r = await post(aviso("1", "2"));
    expect(r.status).toBe(200);
    expect(registrar.mock.calls.map((c) => [c[0], c[1], c[2].leadId])).toEqual([["w1", "tok", "1"], ["w1", "tok", "2"]]);
  });
  it("lo que no es un formulario se confirma sin hacer nada", async () => {
    const r = await post(JSON.stringify({ object: "page", entry: [{ changes: [{ field: "feed", value: {} }] }] }));
    expect(await r.json()).toEqual({ ok: true, ignored: true });
  });
  it("si alguno falla devuelve 500 para que Meta reintente; repetidos cuentan como bien", async () => {
    registrar.mockImplementationOnce(async () => "REPETIDA").mockImplementationOnce(async () => "META_FALLO");
    expect((await post(aviso("1", "2"))).status).toBe(500);
    registrar.mockImplementationOnce(async () => { throw new Error("x"); });
    expect((await post(aviso("3"))).status).toBe(500);
  });
});
