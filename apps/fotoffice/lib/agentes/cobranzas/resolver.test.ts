import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
// Trae el SDK de Claude, que no está instalado acá: las pruebas pasan un redactor falso.
vi.mock("@repo/dnx-bot", () => ({ Anthropic: class {} }));

const { resolverCobranza, MAX_CORRECCIONES_COBRANZA, TEXTOS_COBRANZA } = await import("./resolver");
const { TEXTO_YA_RESUELTA } = await import("../catalogo");
const { waIdDe } = await import("../../bandeja/telefono");
import type { enviarAvisoPorWhatsapp } from "../../bandeja/aviso-sistema";
import type { enviarPlantilla } from "../../bandeja/plantilla-meta";
import type { RedactarCobranza } from "./redactor";

const WS = "ws-1";
const CAMI = 20;
const TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";
/** Un instante en hora argentina. */
const ar = (s: string) => new Date(`${s}-03:00`);
/** Una columna `@db.Date`: medianoche UTC de ese día. */
const dia = (s: string) => new Date(`${s}T00:00:00.000Z`);
const AHORA = ar("2026-12-27T10:00:00");
const HORA = 3_600_000;
const TELEFONO = "341 555-1234";
const WA = waIdDe(TELEFONO)!;
const TEXTO_CLAUDE = "Hola Ana, ¿cómo estás? Te escribimos por la cuota del XV de Lola. DNX Estudio";
const TEXTO_NUEVO = "Hola Ana, te escribimos por la cuota del XV de Lola. Versión más corta. DNX Estudio";

function botApi() {
  const llamadas: { metodo: string; cuerpo: Record<string, unknown> }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    llamadas.push({ metodo: String(url).split("/").pop()!, cuerpo: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 88 } }), { status: 200 });
  }) as typeof fetch;
  return { f, llamadas };
}

let api = botApi();
let redactar = vi.fn<RedactarCobranza>(async () => ({ ok: true, texto: TEXTO_NUEVO }));
let enviarTexto = vi.fn<typeof enviarAvisoPorWhatsapp>(async () => "ENVIADO");
let enviarPlantillaFalsa = vi.fn<typeof enviarPlantilla>(async () => ({ ok: true, simulado: false, waMessageId: "wamid.1" }));
const chatTelegram = { token: TOKEN, chatId: "901" };
const deps = (extra: { plantillasAprobadas?: boolean } = {}) => ({
  redactar, telegram: { fetch: api.f }, chat: chatTelegram, ahora: () => AHORA, enviarTexto, enviarPlantilla: enviarPlantillaFalsa, ...extra,
});

/** El chat de WhatsApp de Ana, con su último mensaje hace `horas`. */
function chat(horas: number) {
  B.agregar("fotofficeWaChat", {
    id: "ch1", workspaceId: WS, canal: "WHATSAPP", waId: WA, clientId: "cl1", estado: "BOT", ultimoEntranteEn: new Date(AHORA.getTime() - horas * HORA), ultimoMensajeEn: AHORA,
  });
}

/** Un cobro imputado a una cuota. */
function pagar(cuotaId: string, monto: number) {
  const cobroId = `co-${cuotaId}-${monto}`;
  B.agregar("fotofficeCobro", { id: cobroId, workspaceId: WS, pedidoId: "pe1", amountArs: monto.toFixed(2), voidedAt: null });
  B.agregar("fotofficeCobroImputacion", { id: `im-${cobroId}`, workspaceId: WS, cobroId, cuotaId, amountArs: monto.toFixed(2) });
}

/** El reclamo «c1» ya guardado (por omisión, paso 1 con el texto de Claude). */
function cobranza(d: Record<string, unknown> = {}) {
  B.agregar("fotofficeCobranza", {
    id: "c1", workspaceId: WS, pedidoId: "pe1", cuotaIds: ["q-pe1"], montoArs: "150000.00", vencimientoBase: dia("2026-12-26"), paso: 1,
    texto: TEXTO_CLAUDE, estado: "PENDIENTE", correcciones: 0, correccionesPedidas: [], venceEn: new Date(AHORA.getTime() + 48 * HORA), creadaEn: AHORA, ...d,
  });
}

beforeEach(() => {
  B.vaciar();
  api = botApi();
  redactar = vi.fn<RedactarCobranza>(async () => ({ ok: true, texto: TEXTO_NUEVO }));
  enviarTexto = vi.fn<typeof enviarAvisoPorWhatsapp>(async () => "ENVIADO");
  enviarPlantillaFalsa = vi.fn<typeof enviarPlantilla>(async () => ({ ok: true, simulado: false, waMessageId: "wamid.1" }));
  vi.stubEnv("FOTOFFICE_PERIODISTA_WORKSPACE_ID", WS);
  vi.stubEnv("TELEGRAM_AGENTES_BOT_TOKEN", TOKEN);
  vi.stubEnv("FOTOFFICE_COBRANZA_PLANTILLAS", "");
  B.agregar("user", { id: CAMI, name: "Camila Ríos", email: "cami@example.com" });
  B.agregar("fotofficeEquipoFicha", { workspaceId: WS, userId: CAMI, apodo: "Cami" });
  B.agregar("fotofficeWaConexion", { workspaceId: WS, modo: "REAL", phoneNumberId: "111" });
  B.agregar("fotofficeCobroAjustes", { workspaceId: WS, alias: "dnx.estudio", cbuCvu: "0000003100010000000001", titular: "Daniel Cuart" });
  B.agregar("fotofficeWorkspaceBranding", { workspaceId: WS, publicSlug: "dnx", commercialName: "DNX Estudio" });
  B.agregar("workspace", { id: WS, name: "Espacio DNX" });
  B.agregar("client", { id: "cl1", workspaceId: WS, firstName: "Ana", lastName: "Pérez", businessName: null, phone: TELEFONO });
  B.agregar("fotofficePedido", {
    id: "pe1", workspaceId: WS, number: "N1", clientId: "cl1", status: "CONFIRMADO", items: [], totals: {}, totalArs: "0", eventDate: dia("2026-11-14"), createdAt: ar("2026-10-01T10:00:00"),
  });
  B.agregar("fotofficePedidoCuota", { id: "q-pe1", workspaceId: WS, pedidoId: "pe1", position: 1, dueDate: dia("2026-12-26"), amountArs: "150000.00", suggestedMethod: null });
  B.agregar("fotofficeProyecto", { id: "pr-pe1", workspaceId: WS, number: "P1", name: "XV de Lola", clientId: "cl1", pedidoId: "pe1", pedidoItemIndex: 0, createdAt: ar("2026-10-01T10:00:00") });
  B.agregar("fotofficeAgenteMensaje", { workspaceId: WS, agente: "COBRANZAS", refId: "c1", chatId: "901", messageId: 71, tipo: "PROPUESTA" });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const fila = () => B.datos.fotofficeCobranza.find((f) => f.id === "c1")!;
const sinEnvios = () => {
  expect(enviarTexto).not.toHaveBeenCalled();
  expect(enviarPlantillaFalsa).not.toHaveBeenCalled();
};

describe("resolverCobranza: aprobar", () => {
  it("con la ventana abierta: manda el texto con el bloque de transferencia por la Bandeja y el bot queda en pausa", async () => {
    cobranza();
    chat(2);
    const r = await resolverCobranza("c1", "APROBAR", { userId: CAMI }, deps());
    expect(r).toEqual({ ok: true, texto: TEXTOS_COBRANZA.enviado });

    expect(enviarTexto).toHaveBeenCalledTimes(1);
    const [ws, waId, texto, opciones] = enviarTexto.mock.calls[0]!;
    expect([ws, waId, opciones]).toEqual([WS, WA, { autor: "Cobranzas" }]);
    expect(texto.startsWith(TEXTO_CLAUDE)).toBe(true);
    expect(texto).toContain("Monto a transferir: $150.000\nAlias: dnx.estudio\nCBU/CVU: 0000003100010000000001");
    expect(texto.endsWith("Cuando transfieras, mandanos el comprobante por acá. 🙌")).toBe(true);
    expect(enviarPlantillaFalsa).not.toHaveBeenCalled();

    expect(fila()).toMatchObject({ estado: "ENVIADA", via: "TEXTO", resueltaPor: CAMI, resueltaEn: AHORA, error: null });
    expect(B.datos.fotofficeWaChat[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: null });
    expect(B.datos.fotofficeWaChat[0]!.botPausadoHasta).toBeInstanceOf(Date);
    expect(B.datos.fotofficeWaMensaje.map((m) => m.texto)).toEqual(["Reclamo de cuota enviado por Cami. El bot vuelve a atender en 4 h."]);
  });

  it("pago parcial entre la propuesta y la aprobación: se pide sólo el saldo nuevo", async () => {
    cobranza();
    chat(2);
    pagar("q-pe1", 50000);
    expect(await resolverCobranza("c1", "APROBAR", { userId: CAMI }, deps())).toMatchObject({ ok: true });
    expect(enviarTexto.mock.calls[0]![2]).toContain("Monto a transferir: $100.000");
    expect(Number(fila().montoArs)).toBe(100000);
    expect(fila()).toMatchObject({ estado: "ENVIADA" });
  });

  it("con la ventana cerrada y las plantillas aprobadas: manda la plantilla y la deja en el chat", async () => {
    cobranza({ texto: "" });
    chat(30);
    const r = await resolverCobranza("c1", "APROBAR", { userId: CAMI }, deps({ plantillasAprobadas: true }));
    expect(r).toEqual({ ok: true, texto: TEXTOS_COBRANZA.enviadoPlantilla });

    expect(enviarTexto).not.toHaveBeenCalled();
    expect(enviarPlantillaFalsa).toHaveBeenCalledTimes(1);
    const [conexion, waId, plantilla] = enviarPlantillaFalsa.mock.calls[0]!;
    expect(conexion).toMatchObject({ workspaceId: WS, modo: "REAL", phoneNumberId: "111" });
    expect(waId).toBe(WA);
    expect(plantilla).toEqual({
      nombre: "recordatorio_cuota", idioma: "es_AR", cuerpo: ["Ana", "XV de Lola", "$150.000", "dnx.estudio", "0000003100010000000001", "Daniel Cuart"],
    });

    expect(B.datos.fotofficeWaMensaje).toContainEqual(
      expect.objectContaining({
        chatId: "ch1", direccion: "SALIENTE", autor: "BOT", autorLabel: "Cobranzas", tipo: "PLANTILLA", estadoEnvio: "ENVIADO", waMessageId: "wamid.1",
        texto: expect.stringContaining("recordatorio_cuota"),
      }),
    );
    expect(fila()).toMatchObject({ estado: "ENVIADA", via: "PLANTILLA", resueltaPor: CAMI });
    expect(B.datos.fotofficeWaChat[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: null });
  });

  it("si el aviso de texto encuentra la ventana ya cerrada, sale con la plantilla", async () => {
    cobranza();
    chat(2);
    enviarTexto = vi.fn<typeof enviarAvisoPorWhatsapp>(async () => "VENTANA_CERRADA");
    const r = await resolverCobranza("c1", "APROBAR", { userId: CAMI }, deps({ plantillasAprobadas: true }));
    expect(r).toEqual({ ok: true, texto: TEXTOS_COBRANZA.enviadoPlantilla });
    expect(enviarPlantillaFalsa).toHaveBeenCalledTimes(1);
    expect(fila()).toMatchObject({ estado: "ENVIADA", via: "PLANTILLA" });
  });

  it("con la ventana cerrada y sin plantillas: queda pendiente sin mandar nada", async () => {
    cobranza({ texto: "" });
    chat(30);
    expect(await resolverCobranza("c1", "APROBAR", { userId: CAMI }, deps())).toEqual({ ok: false, texto: TEXTOS_COBRANZA.sinPlantillas });
    sinEnvios();
    expect(fila()).toMatchObject({ estado: "PENDIENTE", via: null, resueltaPor: null, resueltaEn: null });
    expect(B.datos.fotofficeWaChat[0]).toMatchObject({ estado: "BOT" });
  });

  it("cuota pagada antes de aprobar: PAGADA y no se manda nada", async () => {
    cobranza();
    chat(2);
    pagar("q-pe1", 150000);
    expect(await resolverCobranza("c1", "APROBAR", { userId: CAMI }, deps())).toEqual({ ok: true, texto: TEXTOS_COBRANZA.pagada });
    sinEnvios();
    expect(fila()).toMatchObject({ estado: "PAGADA", resueltaEn: AHORA });
  });

  it("sin teléfono ni chat: queda ENVIADA y devuelve el mensaje para copiar", async () => {
    cobranza();
    B.datos.client[0]!.phone = null;
    const r = await resolverCobranza("c1", "APROBAR", { userId: CAMI }, deps());
    expect(r).toMatchObject({ ok: true, texto: TEXTOS_COBRANZA.sinTelefono });
    expect(r.copiar).toContain(TEXTO_CLAUDE);
    expect(r.copiar).toContain("Monto a transferir: $150.000");
    sinEnvios();
    expect(fila()).toMatchObject({ estado: "ENVIADA", via: null, resueltaPor: CAMI });
  });

  it("sin teléfono: el aviso es el del diseño y no depende de las plantillas de Meta", async () => {
    cobranza();
    B.datos.client[0]!.phone = null;
    const r = await resolverCobranza("c1", "APROBAR", { userId: CAMI }, deps({ plantillasAprobadas: false }));
    expect(TEXTOS_COBRANZA.sinTelefono).toBe("No tiene teléfono cargado: copiá el mensaje y mandalo por otro lado.");
    expect(r).toMatchObject({ ok: true, texto: TEXTOS_COBRANZA.sinTelefono });
    expect(r.copiar!.startsWith(TEXTO_CLAUDE)).toBe(true);
  });

  it("sin teléfono y una fila vieja sin texto: lo copiado es el bloque para transferir, nunca la descripción de la plantilla", async () => {
    cobranza({ texto: "" });
    B.datos.client[0]!.phone = null;
    const r = await resolverCobranza("c1", "APROBAR", { userId: CAMI }, deps());
    expect(r.copiar).not.toContain("Plantilla de Meta");
    expect(r.copiar!.startsWith("Monto a transferir: $150.000")).toBe(true);
    expect(r.copiar).toContain("Alias: dnx.estudio");
  });

  it("si guardar la plantilla en el chat falla después de que Meta la aceptó, igual cuenta como enviada (no se manda dos veces)", async () => {
    cobranza({ texto: "" });
    chat(30);
    const chats = B.tablas.fotofficeWaChat;
    const original = chats.findFirst;
    chats.findFirst = async (a) => {
      if (enviarPlantillaFalsa.mock.calls.length > 0) throw new Error("la base se cayó");
      return original(a);
    };
    let r;
    try {
      r = await resolverCobranza("c1", "APROBAR", { userId: CAMI }, deps({ plantillasAprobadas: true }));
    } finally {
      chats.findFirst = original;
    }
    expect(r).toEqual({ ok: true, texto: TEXTOS_COBRANZA.enviadoPlantilla });
    expect(enviarPlantillaFalsa).toHaveBeenCalledTimes(1);
    expect(fila()).toMatchObject({ estado: "ENVIADA", via: "PLANTILLA", error: null });
    // Reaprobar no manda otra vez.
    expect(await resolverCobranza("c1", "APROBAR", { userId: CAMI }, deps({ plantillasAprobadas: true }))).toEqual({ ok: false, texto: TEXTO_YA_RESUELTA });
    expect(enviarPlantillaFalsa).toHaveBeenCalledTimes(1);
  });

  it("si anotar la vía falla después de mandar el texto, igual cuenta como enviado", async () => {
    cobranza();
    chat(2);
    const cobranzas = B.tablas.fotofficeCobranza;
    const original = cobranzas.update;
    cobranzas.update = async (a) => {
      if (enviarTexto.mock.calls.length > 0) throw new Error("la base se cayó");
      return original(a);
    };
    try {
      expect(await resolverCobranza("c1", "APROBAR", { userId: CAMI }, deps())).toEqual({ ok: true, texto: TEXTOS_COBRANZA.enviado });
    } finally {
      cobranzas.update = original;
    }
    expect(fila()).toMatchObject({ estado: "ENVIADA", resueltaPor: CAMI });
    expect(B.datos.fotofficeWaChat[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: null });
  });

  it("aprobado desde Telegram por Daniel (sin usuario): el bot queda en pausa y la nota dice Daniel", async () => {
    cobranza();
    chat(2);
    expect(await resolverCobranza("c1", "APROBAR", { userId: null }, deps())).toEqual({ ok: true, texto: TEXTOS_COBRANZA.enviado });
    expect(B.datos.fotofficeWaChat[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: null });
    expect(B.datos.fotofficeWaMensaje.map((m) => m.texto)).toEqual(["Reclamo de cuota enviado por Daniel. El bot vuelve a atender en 4 h."]);
  });

  it("sin alias ni CBU/CVU: no se manda y queda pendiente", async () => {
    cobranza();
    chat(2);
    B.datos.fotofficeCobroAjustes[0]!.alias = null;
    B.datos.fotofficeCobroAjustes[0]!.cbuCvu = null;
    expect(await resolverCobranza("c1", "APROBAR", { userId: CAMI }, deps())).toEqual({ ok: false, texto: TEXTOS_COBRANZA.sinDatos });
    expect(TEXTOS_COBRANZA.sinDatos).toBe("Faltan los datos para transferir en Configuración → Presupuestos.");
    sinEnvios();
    expect(fila()).toMatchObject({ estado: "PENDIENTE" });
  });

  it("si Meta rechaza la plantilla: vuelve a PENDIENTE con el código de error", async () => {
    cobranza({ texto: "" });
    chat(30);
    enviarPlantillaFalsa = vi.fn<typeof enviarPlantilla>(async () => ({ ok: false, codigo: "132001" }));
    expect(await resolverCobranza("c1", "APROBAR", { userId: CAMI }, deps({ plantillasAprobadas: true }))).toEqual({ ok: false, texto: TEXTOS_COBRANZA.fallo });
    expect(fila()).toMatchObject({ estado: "PENDIENTE", error: "132001", via: null, resueltaPor: null, resueltaEn: null });
    expect(B.datos.fotofficeWaMensaje).toContainEqual(expect.objectContaining({ tipo: "PLANTILLA", estadoEnvio: "FALLO", errorCodigo: "132001" }));
    // Si no salió, el chat no se toma.
    expect(B.datos.fotofficeWaChat[0]).toMatchObject({ estado: "BOT" });
  });

  it("si el texto no sale: vuelve a PENDIENTE con el error", async () => {
    cobranza();
    chat(2);
    enviarTexto = vi.fn<typeof enviarAvisoPorWhatsapp>(async () => "FALLO");
    expect(await resolverCobranza("c1", "APROBAR", { userId: CAMI }, deps())).toEqual({ ok: false, texto: TEXTOS_COBRANZA.fallo });
    expect(fila()).toMatchObject({ estado: "PENDIENTE", error: "FALLO" });
  });

  it("dos aprobaciones a la vez mandan un solo mensaje", async () => {
    cobranza();
    chat(2);
    const [a, b] = await Promise.all([
      resolverCobranza("c1", "APROBAR", { userId: CAMI }, deps()),
      resolverCobranza("c1", "APROBAR", { userId: CAMI }, deps()),
    ]);
    expect(enviarTexto).toHaveBeenCalledTimes(1);
    expect([a.texto, b.texto].sort()).toEqual([TEXTOS_COBRANZA.enviado, TEXTO_YA_RESUELTA].sort());
  });

  it("paso 3: anota que ya llamó, sin envíos", async () => {
    cobranza({ paso: 3, texto: "" });
    chat(2);
    expect(await resolverCobranza("c1", "APROBAR", { userId: CAMI }, deps())).toEqual({ ok: true, texto: TEXTOS_COBRANZA.llamado });
    sinEnvios();
    expect(fila()).toMatchObject({ estado: "ENVIADA", via: null, resueltaPor: CAMI });
  });

  it("una ya ENVIADA: «Ya estaba resuelta»", async () => {
    cobranza({ estado: "ENVIADA" });
    chat(2);
    expect(await resolverCobranza("c1", "APROBAR", { userId: CAMI }, deps())).toEqual({ ok: false, texto: TEXTO_YA_RESUELTA });
    sinEnvios();
  });

  it("pedido cancelado entre la propuesta y la aprobación: se cierra DESCARTADA sin mandar nada", async () => {
    cobranza();
    chat(2);
    B.datos.fotofficePedido[0]!.status = "CANCELADO";
    expect(await resolverCobranza("c1", "APROBAR", { userId: CAMI }, deps())).toEqual({ ok: true, texto: TEXTOS_COBRANZA.cancelado });
    expect(TEXTOS_COBRANZA.cancelado).toBe("El pedido se canceló: no se mandó nada.");
    sinEnvios();
    expect(fila()).toMatchObject({ estado: "DESCARTADA", resueltaPor: CAMI, resueltaEn: AHORA });
  });

  it("pedido cancelado con el paso 3: tampoco se anota el llamado", async () => {
    cobranza({ paso: 3, texto: "" });
    B.datos.fotofficePedido[0]!.status = "CANCELADO";
    expect(await resolverCobranza("c1", "APROBAR", { userId: CAMI }, deps())).toMatchObject({ texto: TEXTOS_COBRANZA.cancelado });
    expect(fila()).toMatchObject({ estado: "DESCARTADA" });
  });

  it("un reclamo que no existe", async () => {
    expect(await resolverCobranza("nada", "APROBAR", { userId: CAMI }, deps())).toEqual({ ok: false, texto: TEXTOS_COBRANZA.noExiste });
  });
});

describe("resolverCobranza: corregir y descartar", () => {
  it("un reclamo que sale con plantilla no se corrige", async () => {
    cobranza({ texto: "" });
    chat(30);
    expect(await resolverCobranza("c1", "CORREGIR", { userId: CAMI, pedido: "más corto" }, deps({ plantillasAprobadas: true }))).toEqual({
      ok: false, texto: TEXTOS_COBRANZA.noSeCorrige,
    });
    expect(redactar).not.toHaveBeenCalled();
  });

  it("con la ventana ya cerrada tampoco (saldría con la plantilla)", async () => {
    cobranza();
    chat(30);
    expect(await resolverCobranza("c1", "CORREGIR", { userId: CAMI, pedido: "más corto" }, deps())).toMatchObject({ texto: TEXTOS_COBRANZA.noSeCorrige });
  });

  it("sin teléfono se puede corregir: el texto es para copiar, no una plantilla", async () => {
    cobranza();
    B.datos.client[0]!.phone = null;
    expect(await resolverCobranza("c1", "CORREGIR", { userId: CAMI, pedido: "más corto" }, deps())).toEqual({ ok: true, texto: TEXTOS_COBRANZA.corregido });
    expect(fila()).toMatchObject({ texto: TEXTO_NUEVO, correcciones: 1 });
    const envio = String(api.llamadas.at(-1)!.cuerpo.text);
    expect(envio).toContain("No tiene teléfono cargado: copiá el mensaje y mandalo por otro lado.");
    expect(JSON.stringify(api.llamadas.at(-1)!.cuerpo.reply_markup)).not.toContain("Aprobar y enviar");
  });

  it("con 5 correcciones llega al tope", async () => {
    expect(MAX_CORRECCIONES_COBRANZA).toBe(5);
    cobranza({ correcciones: 5 });
    chat(2);
    expect(await resolverCobranza("c1", "CORREGIR", { userId: CAMI, pedido: "más corto" }, deps())).toEqual({ ok: false, texto: TEXTOS_COBRANZA.tope });
    expect(redactar).not.toHaveBeenCalled();
  });

  it("sin pedido, pide qué cambiar", async () => {
    cobranza();
    chat(2);
    expect(await resolverCobranza("c1", "CORREGIR", { userId: CAMI, pedido: "  " }, deps())).toEqual({ ok: false, texto: TEXTOS_COBRANZA.faltaPedido });
  });

  it("corregir: reescribe con el texto anterior, suma la corrección y manda la versión nueva sin los botones viejos", async () => {
    cobranza();
    chat(2);
    expect(await resolverCobranza("c1", "CORREGIR", { userId: CAMI, pedido: "más corto" }, deps())).toEqual({ ok: true, texto: TEXTOS_COBRANZA.corregido });
    expect(redactar.mock.calls[0]![0]).toMatchObject({ datos: { paso: 1, nombre: "Ana Pérez" }, anterior: { texto: TEXTO_CLAUDE, pedido: "más corto" } });
    expect(fila()).toMatchObject({ estado: "PENDIENTE", texto: TEXTO_NUEVO, correcciones: 1, correccionesPedidas: ["más corto"] });
    sinEnvios();

    expect(api.llamadas.map((l) => l.metodo)).toEqual(["editMessageReplyMarkup", "sendMessage"]);
    const envio = api.llamadas[1]!.cuerpo;
    expect(envio.chat_id).toBe("901");
    expect(String(envio.text)).toContain("versión 2");
    expect(String(envio.text)).toContain("Versión más corta.");
    expect(String(envio.text)).toContain("Monto a transferir: $150.000");
    expect(JSON.stringify(envio.reply_markup)).toContain("co:a:c1");
  });

  it("corregir un reclamo de un pedido cancelado: se cierra sin llamar al redactor", async () => {
    cobranza();
    chat(2);
    B.datos.fotofficePedido[0]!.status = "CANCELADO";
    expect(await resolverCobranza("c1", "CORREGIR", { userId: CAMI, pedido: "más corto" }, deps())).toEqual({ ok: true, texto: TEXTOS_COBRANZA.cancelado });
    expect(redactar).not.toHaveBeenCalled();
    sinEnvios();
    expect(api.llamadas).toHaveLength(0);
    expect(fila()).toMatchObject({ estado: "DESCARTADA", resueltaPor: CAMI, resueltaEn: AHORA, texto: TEXTO_CLAUDE, correcciones: 0 });
  });

  it("descartar: queda DESCARTADA", async () => {
    cobranza();
    chat(2);
    expect(await resolverCobranza("c1", "DESCARTAR", { userId: CAMI }, deps())).toEqual({ ok: true, texto: TEXTOS_COBRANZA.descartado });
    sinEnvios();
    expect(fila()).toMatchObject({ estado: "DESCARTADA", resueltaPor: CAMI, resueltaEn: AHORA });
    expect(fila().motivoDescarte ?? null).toBeNull();
  });

  it("descartar con motivo: queda anotado; un motivo que no está en la lista no se guarda", async () => {
    cobranza();
    chat(2);
    expect(await resolverCobranza("c1", "DESCARTAR", { userId: CAMI, motivoId: "PAGA_AL_RETIRAR" }, deps())).toEqual({ ok: true, texto: TEXTOS_COBRANZA.descartado });
    expect(fila()).toMatchObject({ estado: "DESCARTADA", motivoDescarte: "PAGA_AL_RETIRAR" });
  });

  it("un motivo inventado se guarda como null", async () => {
    cobranza();
    chat(2);
    await resolverCobranza("c1", "DESCARTAR", { userId: CAMI, motivoId: "CUALQUIERA" }, deps());
    expect(fila()).toMatchObject({ estado: "DESCARTADA", motivoDescarte: null });
  });
});
