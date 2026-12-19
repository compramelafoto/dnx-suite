import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
vi.mock("@/lib/integrations/whatsapp/credentials", () => ({ leerTokenWhatsapp: vi.fn(async () => null), hayTokenWhatsapp: vi.fn(), guardarTokenWhatsapp: vi.fn() }));
vi.mock("@/lib/carpetas/almacen", () => ({ flujoDeArchivo: vi.fn(async () => null) }));
const incidentes: string[] = [];
vi.mock("@/lib/dnx-bot/incidentes", () => ({ reportarIncidente: vi.fn(async (p: { codigo: string }) => void incidentes.push(p.codigo)) }));
vi.mock("@/lib/dnx-bot/anthropic", () => ({ clienteAnthropic: () => ({}) }));
vi.mock("../bot/uso", () => ({ usoWa: vi.fn(async () => ({ mensajesHoyPersona: 0, gastoMesGlobal: 0, gastoMesWorkspace: 0 })), registrarUsoWa: vi.fn(async () => undefined) }));
vi.mock("../bot/interruptor", () => ({ botEncendido: vi.fn(async () => true) }));

const { responderConBot } = await import("../bot/responder");
const { TEXTO_SI_FALLA_SOPORTE } = await import("./responder");
const { leerLista } = await import("./config");

const AHORA = new Date("2026-12-18T18:00:00.000Z");
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- base en memoria
const P = B.prisma as Record<string, any>;
const mensajes = () => B.datos.fotofficeWaMensaje;
const CONFIG = {
  enabled: true, model: "claude-sonnet-5-5", effort: "medium" as const, maxIterations: 8, telegram: null, anthropicApiKey: "k",
  limits: { maxMessagesPerUserPerDay: 60, monthlyCapMicroUsd: 15_000_000, workspaceMonthlyCapMicroUsd: 10_000_000 },
};
const SOPORTE = { workspaceId: "wd", fotografos: leerLista("0341 15 555-0101=12"), url: "https://x", secreto: "s" };

async function chat(waId: string, mensajesCliente: { tipo?: string; texto?: string | null; media?: unknown }[]) {
  await P.fotofficeWaConexion.create({ data: { workspaceId: "wd", modo: "SIMULADO" } });
  const c = await P.fotofficeWaChat.create({ data: { workspaceId: "wd", waId, nombre: "Fotógrafa", ultimoMensajeEn: AHORA, ultimoEntranteEn: AHORA } });
  for (const [i, m] of mensajesCliente.entries()) {
    await P.fotofficeWaMensaje.create({
      data: { workspaceId: "wd", chatId: c.id, direccion: "ENTRANTE", autor: "CLIENTE", tipo: m.tipo ?? "TEXTO", texto: m.texto ?? null, media: m.media ?? null, estadoEnvio: "RECIBIDO", createdAt: new Date(AHORA.getTime() - (mensajesCliente.length - i) * 1000) },
    });
  }
  return c.id as string;
}

function deps(pedir: (c: unknown) => Promise<unknown>, extra: Record<string, unknown> = {}) {
  const avisos: string[] = [];
  return {
    avisos,
    d: {
      ahora: () => AHORA, esperar: async () => undefined, config: () => CONFIG,
      turno: async () => { throw new Error("no debería usar el bot del estudio"); },
      avisarDerivacion: async (_w: string, chatId: string) => void avisos.push(chatId),
      soporte: { config: () => SOPORTE, deps: { pedir, ...extra } },
    },
  };
}

beforeEach(() => {
  B.vaciar();
  incidentes.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("bot de fotógrafos (número de Daniel)", () => {
  it("a un fotógrafo marcado le contesta CLF con su usuario", async () => {
    const chatId = await chat("5493415550101", [{ texto: "hola" }, { texto: "¿por qué no veo las impresas?" }]);
    const pedidos: unknown[] = [];
    const { d } = deps(async (c) => (pedidos.push(c), { ok: true, texto: "Porque el álbum 1955 no tiene impresas activas.", avisarADaniel: null }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await responderConBot(chatId, d as any)).toBe("respondio");
    expect(pedidos[0]).toMatchObject({ userId: 12, userText: "hola\n¿por qué no veo las impresas?", history: [] });
    expect(mensajes().find((m) => m.autor === "BOT")?.texto).toBe("Porque el álbum 1955 no tiene impresas activas.");
  });

  it("a un contacto que Daniel no marcó no le contesta nadie", async () => {
    const chatId = await chat("5491155551234", [{ texto: "hola" }]);
    const pedir = vi.fn();
    const { d } = deps(pedir);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await responderConBot(chatId, d as any)).toBe("nada");
    expect(pedir).not.toHaveBeenCalled();
    expect(mensajes().filter((m) => m.autor === "BOT")).toHaveLength(0);
  });

  it("pasa el audio a texto una sola vez y lo manda como lo que dijo", async () => {
    const audio = { id: "m1", descarga: "LISTO", clave: "bandeja/a.ogg", mimeType: "audio/ogg" };
    const chatId = await chat("5493415550101", [{ tipo: "AUDIO", media: audio }]);
    const transcribir = vi.fn(async () => "¿cómo le saco el margen?");
    const pedidos: { userText: string }[] = [];
    const { d } = deps(async (c) => (pedidos.push(c as { userText: string }), { ok: true, texto: "Desde Ventas.", avisarADaniel: null }), {
      transcribir, leerArchivo: async () => Buffer.from("ogg"),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await responderConBot(chatId, d as any);
    expect(pedidos[0]!.userText).toBe("[audio] ¿cómo le saco el margen?");
    expect(transcribir).toHaveBeenCalledTimes(1);
    expect((mensajes().find((m) => m.tipo === "AUDIO")!.media as { transcripcion: string }).transcripcion).toBe("¿cómo le saco el margen?");
  });

  it("manda las capturas del último mensaje como imágenes", async () => {
    const foto = { id: "m1", descarga: "LISTO", clave: "bandeja/c.png", mimeType: "image/png", bytes: 1000, ancho: 800, alto: 600 };
    const chatId = await chat("5493415550101", [{ tipo: "IMAGEN", media: foto, texto: "¿esto qué es?" }]);
    const pedidos: { imagenes?: { mime: string; base64: string }[] }[] = [];
    const { d } = deps(async (c) => (pedidos.push(c as never), { ok: true, texto: "Es el simulador.", avisarADaniel: null }), {
      leerArchivo: async () => Buffer.from("png"),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await responderConBot(chatId, d as any);
    expect(pedidos[0]!.imagenes).toEqual([{ mime: "image/png", base64: Buffer.from("png").toString("base64") }]);
  });

  it("si CLF falla: «Dejame chequearlo», el chat pasa a Daniel y le llega el aviso", async () => {
    const chatId = await chat("5493415550101", [{ texto: "hola" }]);
    const { d, avisos } = deps(async () => ({ ok: false, motivo: "clf_tardo" }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await responderConBot(chatId, d as any)).toBe("derivo");
    expect(mensajes().find((m) => m.autor === "BOT")?.texto).toBe(TEXTO_SI_FALLA_SOPORTE);
    expect(B.datos.fotofficeWaChat[0].estado).toBe("HUMANO");
    expect(avisos).toEqual([chatId]);
    expect(incidentes).toContain("fotografos_clf_tardo");
  });

  it("si el bot pide a Daniel, contesta y deja el chat para él", async () => {
    const chatId = await chat("5493415550101", [{ texto: "me cobraron mal" }]);
    const { d, avisos } = deps(async () => ({ ok: true, texto: "Se lo paso a Daniel, ya lo revisa.", avisarADaniel: "cobro mal" }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await responderConBot(chatId, d as any)).toBe("derivo");
    expect(B.datos.fotofficeWaChat[0].estado).toBe("HUMANO");
    expect(avisos).toEqual([chatId]);
  });
});
