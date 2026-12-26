import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
// Trae el SDK de Claude, que no está instalado acá: las pruebas pasan un redactor falso.
vi.mock("@repo/dnx-bot", () => ({ Anthropic: class {} }));

const { resolverSaludo, MAX_CORRECCIONES_SALUDO } = await import("./resolver");
import type { Redactar } from "./redactor";

const WS = "ws-1";
const CAMI = 20;
const TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";
const AHORA = new Date("2026-12-24T13:00:00.000Z");
const TEXTO = "¡Feliz cumple, Orne! Un abrazo de DNX Estudio.";

function botApi() {
  const llamadas: { metodo: string; cuerpo: Record<string, unknown> }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    llamadas.push({ metodo: String(url).split("/").pop()!, cuerpo: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 88 } }), { status: 200 });
  }) as typeof fetch;
  return { f, llamadas };
}

let api = botApi();
let redactar = vi.fn<Redactar>(async () => ({ ok: true, texto: "¡Feliz cumple, Orne! Versión más corta." }));
const chat = { token: TOKEN, chatId: "901" };
const deps = () => ({ redactar, telegram: { fetch: api.f }, chat, ahora: () => AHORA });

beforeEach(() => {
  B.vaciar();
  api = botApi();
  redactar = vi.fn<Redactar>(async () => ({ ok: true, texto: "¡Feliz cumple, Orne! Versión más corta." }));
  vi.stubEnv("FOTOFFICE_PERIODISTA_WORKSPACE_ID", WS);
  vi.stubEnv("TELEGRAM_AGENTES_BOT_TOKEN", TOKEN);
  B.agregar("client", { id: "cl1", workspaceId: WS, firstName: "Orne", lastName: "Paz", businessName: null, phone: "341 555-1234" });
  B.agregar("fotofficeProyecto", { id: "prF", workspaceId: WS, number: "1", name: "XV de Orne", clientId: "cl1", circuitId: "cE", eventDate: new Date("2020-12-25T00:00:00.000Z") });
  B.agregar("fotofficeSaludo", {
    id: "s1", workspaceId: WS, proyectoId: "prF", clientId: "cl1", fechaEvento: new Date("2020-12-25T00:00:00.000Z"), anio: 2026, tipo: "XV",
    texto: TEXTO, venceEn: new Date("2026-12-26T02:59:59.999Z"), creadoEn: AHORA,
  });
  B.agregar("fotofficeAgenteMensaje", { workspaceId: WS, agente: "SALUDOS", refId: "s1", chatId: "901", messageId: 71, tipo: "PROPUESTA" });
});
afterEach(() => vi.unstubAllEnvs());

const saludo = () => B.datos.fotofficeSaludo.find((s) => s.id === "s1")!;

describe("resolverSaludo", () => {
  it("aprobar: queda APROBADO con quién lo aprobó y devuelve el enlace de WhatsApp con el texto", async () => {
    const r = await resolverSaludo("s1", "APROBAR", { userId: CAMI }, deps());
    expect(r.ok).toBe(true);
    expect(r.abrir).toBe(`https://wa.me/5493415551234?text=${encodeURIComponent(TEXTO)}`);
    expect(r.texto).toContain("WhatsApp");
    expect(saludo()).toMatchObject({ estado: "APROBADO", resueltoPor: CAMI, resueltoEn: AHORA });
  });

  it("sin teléfono aprueba igual y avisa que hay que mandarlo a mano", async () => {
    B.datos.client[0]!.phone = null;
    expect(await resolverSaludo("s1", "APROBAR", { userId: CAMI }, deps())).toEqual({
      ok: true,
      texto: "No tiene teléfono cargado: copiá el saludo y mandalo a mano.",
    });
    expect(saludo()).toMatchObject({ estado: "APROBADO" });
  });

  it("descartar: queda DESCARTADO", async () => {
    expect(await resolverSaludo("s1", "DESCARTAR", { userId: CAMI }, deps())).toMatchObject({ ok: true });
    expect(saludo()).toMatchObject({ estado: "DESCARTADO", resueltoPor: CAMI, resueltoEn: AHORA });
  });

  it("corregir con pedido: reescribe, suma la corrección y manda la versión nueva con botones al mismo chat", async () => {
    const r = await resolverSaludo("s1", "CORREGIR", { userId: CAMI, pedido: "más corto" }, deps());
    expect(r.ok).toBe(true);
    expect(redactar.mock.calls[0]![0]).toMatchObject({ datos: { tipo: "XV", numero: 21 }, correccion: { textoActual: TEXTO, pedido: "más corto" } });
    expect(saludo()).toMatchObject({ estado: "PENDIENTE", texto: "¡Feliz cumple, Orne! Versión más corta.", correcciones: 1, correccionesPedidas: ["más corto"] });
    // Al mensaje viejo se le sacan los botones; la versión nueva sale con botones y queda anotada.
    expect(api.llamadas.map((l) => l.metodo)).toEqual(["editMessageReplyMarkup", "sendMessage"]);
    const envio = api.llamadas[1]!.cuerpo;
    expect(envio.chat_id).toBe("901");
    expect(String(envio.text)).toContain("Versión más corta.");
    expect(envio.reply_markup).toEqual({
      inline_keyboard: [[{ text: "✅ Aprobar", callback_data: "sa:a:s1" }, { text: "❌ Descartar", callback_data: "sa:d:s1" }]],
    });
    expect(B.datos.fotofficeAgenteMensaje).toContainEqual(expect.objectContaining({ refId: "s1", chatId: "901", messageId: 88, tipo: "PROPUESTA" }));
  });

  it("corregir con `destino` (desde «Mi día»): la versión nueva va a ese chat y no al de la responsable", async () => {
    const sinChat = { redactar, telegram: { fetch: api.f }, ahora: () => AHORA };
    const r = await resolverSaludo("s1", "CORREGIR", { userId: 2, pedido: "más corto" }, { ...sinChat, destino: async () => ({ token: TOKEN, chatId: "555" }) });
    expect(r.ok).toBe(true);
    expect(api.llamadas.map((l) => [l.metodo, l.cuerpo.chat_id])).toEqual([["editMessageReplyMarkup", "901"], ["sendMessage", "555"]]);
  });

  it("corregir con `destino` null: la versión nueva queda sólo en «Mi día»", async () => {
    // Sin `destino`, la versión iría al chat de siempre (el de Daniel).
    const { escribirCanal, CLAVE_CANAL_AGENTES } = await import("../canal-reglas");
    B.agregar("systemSettings", {
      key: CLAVE_CANAL_AGENTES,
      value: escribirCanal({ botId: "1", botUsername: "bot", chatId: "777", chatNombre: null, linkedAt: null, webhookSecretHash: "a".repeat(64), linkCode: null, linkCodeExpiresAt: null }),
    });
    const sinChat = { redactar, telegram: { fetch: api.f }, ahora: () => AHORA };
    const r = await resolverSaludo("s1", "CORREGIR", { userId: 2, pedido: "más corto" }, { ...sinChat, destino: async () => null });
    expect(r.ok).toBe(true);
    expect(saludo()).toMatchObject({ texto: "¡Feliz cumple, Orne! Versión más corta.", correcciones: 1 });
    expect(api.llamadas.map((l) => l.metodo)).toEqual(["editMessageReplyMarkup"]);
  });

  it("corregir sin pedido no hace nada", async () => {
    expect(await resolverSaludo("s1", "CORREGIR", { userId: CAMI, pedido: "  " }, deps())).toMatchObject({ ok: false });
    expect(redactar).not.toHaveBeenCalled();
  });

  it("la sexta corrección se rechaza", async () => {
    expect(MAX_CORRECCIONES_SALUDO).toBe(5);
    saludo().correcciones = 5;
    const r = await resolverSaludo("s1", "CORREGIR", { userId: CAMI, pedido: "otra vez" }, deps());
    expect(r.ok).toBe(false);
    expect(r.texto).toContain("5");
    expect(redactar).not.toHaveBeenCalled();
    expect(saludo().correcciones).toBe(5);
  });

  it("si Claude no puede reescribirlo, el saludo queda como estaba", async () => {
    redactar.mockResolvedValueOnce({ ok: false, motivo: "Claude tardó demasiado" });
    const r = await resolverSaludo("s1", "CORREGIR", { userId: CAMI, pedido: "más corto" }, deps());
    expect(r.ok).toBe(false);
    expect(saludo()).toMatchObject({ texto: TEXTO, correcciones: 0 });
  });

  it("si el saludo se corrigió entre que se leyó y se aprueba, no aprueba un texto distinto del del enlace", async () => {
    // Otra pestaña (o Telegram) corrige justo después de que esta lectura vio la versión 0.
    const original = B.tablas.fotofficeSaludo.findUnique;
    let primera = true;
    B.tablas.fotofficeSaludo.findUnique = (async (a: never) => {
      const fila = await original(a);
      if (primera) {
        primera = false;
        Object.assign(saludo(), { texto: "Versión corregida", correcciones: 1 });
      }
      return fila;
    }) as typeof original;
    const r = await resolverSaludo("s1", "APROBAR", { userId: CAMI }, deps());
    B.tablas.fotofficeSaludo.findUnique = original;
    expect(r).toEqual({ ok: false, texto: "El saludo cambió mientras tanto (hay una versión corregida): revisala y aprobala de nuevo." });
    expect(saludo()).toMatchObject({ estado: "PENDIENTE", texto: "Versión corregida" });
  });

  it("resolver dos veces → «Ya estaba resuelta.»", async () => {
    await resolverSaludo("s1", "APROBAR", { userId: CAMI }, deps());
    expect(await resolverSaludo("s1", "DESCARTAR", { userId: CAMI }, deps())).toEqual({ ok: false, texto: "Ya estaba resuelta." });
    expect(saludo()).toMatchObject({ estado: "APROBADO" });
  });

  it("un saludo que no existe", async () => {
    expect(await resolverSaludo("nada", "APROBAR", { userId: CAMI }, deps())).toMatchObject({ ok: false });
  });
});
