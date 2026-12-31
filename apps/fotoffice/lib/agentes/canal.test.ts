import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null } }));

const C = await import("./canal");
const { escribirCanal, CLAVE_CANAL_AGENTES, VARIABLE_TOKEN_AGENTES } = await import("./canal-reglas");
const { espacioDeLosAgentes } = await import("./espacio");

const TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";
const WS = "cmv5z6qxwwmmhf0q5gp8qja1j";
const SABI = 7;

const DE_DANIEL = { token: TOKEN, chatId: "555", esDeDaniel: true };

function encender(agentesEncendido = true, o: { miDia?: boolean } = {}) {
  const miDia = o.miDia ?? true;
  B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, agentesEncendido, encendido: miDia, encendidoDesde: new Date("2026-12-20T00:00:00.000Z"), respaldoUserId: null });
}
function responsable(userId: number | null, o: { miembro?: boolean } = {}) {
  if (userId !== null && (o.miembro ?? true)) B.agregar("workspaceMembership", { userId, workspaceId: WS });
  B.agregar("fotofficeAgenteResponsable", { workspaceId: WS, agente: "PERIODISTA", userId, plazoHoras: 24 });
}
const vincular = (userId: number, chatId: string | null, workspaceId = WS) => B.agregar("fotofficeTelegramPersona", { workspaceId, userId, chatId });

beforeEach(() => {
  B.vaciar();
  vi.stubEnv(VARIABLE_TOKEN_AGENTES, TOKEN);
  B.agregar("systemSettings", {
    key: CLAVE_CANAL_AGENTES,
    value: escribirCanal({ botId: "1", botUsername: "bot", chatId: "555", chatNombre: null, linkedAt: null, webhookSecretHash: "a".repeat(64), linkCode: null, linkCodeExpiresAt: null }),
  });
  return () => vi.unstubAllEnvs();
});

describe("destinoDelAgente", () => {
  it("con el interruptor apagado va al chat de Daniel aunque haya responsable", async () => {
    encender(false);
    responsable(SABI);
    vincular(SABI, "900");
    expect(await C.destinoDelAgente("PERIODISTA")).toEqual(DE_DANIEL);
  });

  it("con agentes prendido pero «Mi día» apagado, va al chat de Daniel aunque haya responsable", async () => {
    encender(true, { miDia: false });
    responsable(SABI);
    vincular(SABI, "900");
    expect(await C.destinoDelAgente("PERIODISTA")).toEqual(DE_DANIEL);
    expect(await C.responsableVigente(WS, "PERIODISTA")).toBeNull();
  });

  it("encendido y sin responsable, al chat de Daniel", async () => {
    encender();
    expect(await C.destinoDelAgente("PERIODISTA")).toEqual(DE_DANIEL);
  });

  it("encendido con Sabi vinculada, a su chat", async () => {
    encender();
    responsable(SABI);
    vincular(SABI, "900");
    expect(await C.destinoDelAgente("PERIODISTA")).toEqual({ token: TOKEN, chatId: "900", esDeDaniel: false });
    expect(await C.rutaDelAgente("PERIODISTA")).toMatchObject({ soloMiDia: false });
  });

  it("encendido con Sabi sin vincular: a ningún chat, queda en su «Mi día»", async () => {
    encender();
    responsable(SABI);
    vincular(SABI, null);
    vincular(SABI, "900", "otro-espacio");
    expect(await C.destinoDelAgente("PERIODISTA")).toBeNull();
    expect(await C.rutaDelAgente("PERIODISTA")).toEqual({ destino: null, soloMiDia: true });
  });

  it("si la responsable ya no es del equipo, vuelve al chat de Daniel", async () => {
    encender();
    responsable(SABI, { miembro: false });
    vincular(SABI, "900");
    expect(await C.destinoDelAgente("PERIODISTA")).toEqual(DE_DANIEL);
  });
});

describe("registrarMensaje", () => {
  it("anota el mensaje una sola vez y no falla si ya estaba", async () => {
    const d = { workspaceId: espacioDeLosAgentes(), agente: "PERIODISTA" as const, refId: "p1", chatId: "900", messageId: 12, tipo: "PROPUESTA" as const };
    await C.registrarMensaje(d);
    await expect(C.registrarMensaje(d)).resolves.toBeUndefined();
    expect(B.datos.fotofficeAgenteMensaje).toEqual([expect.objectContaining(d)]);
  });
});

describe("sacarBotonesAnotados", () => {
  function api() {
    const llamadas: Record<string, unknown>[] = [];
    const fetch = (async (_url: string, init?: RequestInit) => {
      llamadas.push(JSON.parse(String(init?.body ?? "{}")));
      return Response.json({ ok: true, result: true });
    }) as typeof globalThis.fetch;
    return { llamadas, fetch };
  }
  const anotar = (chatId: string, messageId: number, refId = "p1") =>
    B.agregar("fotofficeAgenteMensaje", { workspaceId: WS, agente: "PERIODISTA", refId, chatId, messageId, tipo: "PROPUESTA" });

  it("les saca los botones a los mensajes anotados de esa propuesta, salvo los exceptuados", async () => {
    anotar("900", 50);
    anotar("555", 701);
    anotar("333", 702);
    anotar("900", 51, "otra");
    const t = api();
    await C.sacarBotonesAnotados("PERIODISTA", "p1", [{ chatId: "333", messageId: "702" }], { fetch: t.fetch });
    expect(t.llamadas.map((l) => [l.chat_id, l.message_id])).toEqual([["900", 50], ["555", 701]]);
  });

  it("sin token no hace nada; si Telegram falla, sólo lo registra", async () => {
    anotar("900", 50);
    vi.stubEnv(VARIABLE_TOKEN_AGENTES, "");
    const t = api();
    await C.sacarBotonesAnotados("PERIODISTA", "p1", [], { fetch: t.fetch });
    expect(t.llamadas).toEqual([]);
    vi.stubEnv(VARIABLE_TOKEN_AGENTES, TOKEN);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const rota = (async () => {
      throw new Error("sin red");
    }) as unknown as typeof fetch;
    await expect(C.sacarBotonesAnotados("PERIODISTA", "p1", [], { fetch: rota })).resolves.toBeUndefined();
    log.mockRestore();
  });
});
