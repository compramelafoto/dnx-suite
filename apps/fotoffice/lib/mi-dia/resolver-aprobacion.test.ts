import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// La base en memoria tipa sus tablas como unknown: lo que estas pruebas usan de ellas.
type Modelo = { updateMany(a: unknown): Promise<unknown>; findFirst(a: unknown): Promise<unknown> };

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
const blog = vi.hoisted(() => ({ cambios: [] as number[], borrados: [] as number[] }));

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null, DbNull: null } }));
// Trae el SDK de Claude, que no hace falta: acá nada redacta.
vi.mock("@repo/dnx-bot", () => ({ Anthropic: class {} }));
vi.mock("@/lib/blog/admin-queries", () => ({
  createBlogPost: async () => ({ id: 1 }),
  updateBlogPost: async (_ws: string, id: number) => {
    blog.cambios.push(id);
    return { id };
  },
  deleteBlogPost: async (_ws: string, id: number) => {
    blog.borrados.push(id);
    return true;
  },
}));
// La dueña de un seguimiento tiene que seguir pudiendo vender consultas para resolverlo.
vi.mock("@/lib/permissions/module-access", () => ({ hasModuleLevel: async () => true }));
vi.mock("@/lib/blog/storage", () => ({ uploadBlogImage: async () => ({ ok: false, error: "no se usa" }) }));

const { resolverAprobacion } = await import("./resolver-aprobacion");
const { resolverSaludo } = await import("../agentes/saludos/resolver");
const { publicarPropuesta } = await import("../agentes/periodista/flujo");
const { procesarUpdateAgentes } = await import("../agentes/webhook-agentes");

const WS = "ws-1";
const AHORA = new Date("2026-12-22T15:00:00.000Z");
const DANIEL = 2;
const CAMI = 20;
const SABI = 40;
const TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";
const NOTA = "ckpropuesta00000000000001";

function botApi() {
  const llamadas: { metodo: string; cuerpo: Record<string, unknown> }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    llamadas.push({ metodo: String(url).split("/").pop()!, cuerpo: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 });
  }) as typeof fetch;
  return { f, llamadas };
}

let api = botApi();

beforeEach(() => {
  B.vaciar();
  blog.cambios = [];
  blog.borrados = [];
  api = botApi();
  vi.stubEnv("FOTOFFICE_PERIODISTA_WORKSPACE_ID", WS);
  vi.stubEnv("TELEGRAM_AGENTES_BOT_TOKEN", TOKEN);
  B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, encendido: true, encendidoDesde: new Date("2026-12-20T00:00:00.000Z"), respaldoUserId: DANIEL, agentesEncendido: true });
  for (const [userId, name] of [[DANIEL, "Daniel"], [CAMI, "Camila"], [SABI, "Sabina"]] as const) {
    B.agregar("workspaceMembership", { id: `m${userId}`, workspaceId: WS, userId });
    B.agregar("user", { id: userId, name, email: `u${userId}@ejemplo.com` });
  }
  B.agregar("fotofficeAgenteResponsable", { id: "r1", workspaceId: WS, agente: "PERIODISTA", userId: SABI, plazoHoras: null });
});
afterEach(() => vi.unstubAllEnvs());

function nota(estado = "PENDIENTE") {
  B.agregar("fotofficeAgentePropuesta", {
    id: NOTA, agente: "PERIODISTA", estado, workspaceId: WS, blogPostId: 100, correcciones: 0,
    creadaEn: new Date("2026-12-22T14:00:00.000Z"), datos: { motivo: "CRON", nota: { titulo: "Una nota" } },
  });
  B.agregar("fotofficeAgenteMensaje", { id: "am1", workspaceId: WS, agente: "PERIODISTA", refId: NOTA, chatId: "900", messageId: 77, tipo: "PROPUESTA" });
}
const estadoNota = () => B.datos.fotofficeAgentePropuesta[0]!.estado;
const ctx = (userId = SABI) => ({ workspaceId: WS, userId, respaldoUserId: DANIEL });
const pedirNota = (accion: "APROBAR" | "CORREGIR" | "DESCARTAR", pedido?: string) => ({ agente: "PERIODISTA" as const, tipo: "NOTA" as const, id: NOTA, accion, pedido });
const resolver = (p: Parameters<typeof resolverAprobacion>[1], userId = SABI, deps: Parameters<typeof resolverAprobacion>[3] = {}) =>
  resolverAprobacion(ctx(userId), p, AHORA, { telegram: { fetch: api.f }, ...deps });

const SACA_BOTONES = { metodo: "editMessageReplyMarkup", cuerpo: { chat_id: "900", message_id: 77, reply_markup: { inline_keyboard: [] } } };

describe("resolverAprobacion: nota del Periodista", () => {
  it("aprobar la publica y le saca los botones al mensaje de Telegram", async () => {
    nota();
    const r = await resolver(pedirNota("APROBAR"));
    expect(r.ok).toBe(true);
    expect(r.texto).toContain("Aprobada");
    expect(estadoNota()).toBe("PUBLICADA");
    expect(blog.cambios).toEqual([100]);
    expect(api.llamadas).toEqual([SACA_BOTONES]);
  });

  it("descartar la descarta", async () => {
    nota();
    expect((await resolver(pedirNota("DESCARTAR"))).ok).toBe(true);
    expect(estadoNota()).toBe("DESCARTADA");
    expect(api.llamadas).toEqual([SACA_BOTONES]);
  });

  it("corregir sin texto pide el texto y no llama a la corrección", async () => {
    nota();
    const corregirNota = vi.fn();
    for (const pedido of [undefined, "", "   "]) {
      expect(await resolver(pedirNota("CORREGIR", pedido), SABI, { corregirNota })).toEqual({ ok: false, texto: "Escribí qué querés cambiar." });
    }
    expect(corregirNota).not.toHaveBeenCalled();
  });

  it("corregir con texto llama a la corrección con ese pedido y no toca los botones (los maneja la corrección)", async () => {
    nota();
    const corregirNota = vi.fn(async () => ({ ok: true, texto: "✍️ Versión 2 lista." }));
    expect(await resolver(pedirNota("CORREGIR", "  Más corta  "), SABI, { corregirNota })).toEqual({ ok: true, texto: "✍️ Versión 2 lista." });
    expect(corregirNota).toHaveBeenCalledWith(NOTA, "Más corta", { destino: expect.any(Function) });
    expect(api.llamadas).toEqual([]);
  });

  it("si corrige el respaldo (nota vencida), la versión nueva va a su Telegram y no al de la responsable", async () => {
    nota();
    // Con 24 horas de plazo, la nota creada a las 14:00 del 22/12 está vencida al otro día.
    const despues = new Date("2026-12-23T15:00:00.000Z");
    B.agregar("fotofficeTelegramPersona", { workspaceId: WS, userId: SABI, chatId: "900" });
    B.agregar("fotofficeTelegramPersona", { workspaceId: WS, userId: DANIEL, chatId: "555" });
    const corregirNota = vi.fn(async () => ({ ok: true, texto: "✍️ Versión 2 lista." }));
    await resolverAprobacion(ctx(DANIEL), pedirNota("CORREGIR", "Más corta"), despues, { corregirNota, telegram: { fetch: api.f } });
    const [, , deps] = corregirNota.mock.calls[0] as unknown as [string, string, { destino: () => Promise<unknown> }];
    expect(await deps.destino()).toEqual({ token: TOKEN, chatId: "555" });
  });

  it("si el respaldo no tiene Telegram, la versión nueva queda sólo en «Mi día»", async () => {
    nota();
    const despues = new Date("2026-12-23T15:00:00.000Z");
    B.agregar("fotofficeTelegramPersona", { workspaceId: WS, userId: SABI, chatId: "900" });
    const corregirNota = vi.fn(async () => ({ ok: true, texto: "✍️ Versión 2 lista." }));
    await resolverAprobacion(ctx(DANIEL), pedirNota("CORREGIR", "Más corta"), despues, { corregirNota, telegram: { fetch: api.f } });
    const [, , deps] = corregirNota.mock.calls[0] as unknown as [string, string, { destino: () => Promise<unknown> }];
    expect(await deps.destino()).toBeNull();
  });

  it("publicada desde Telegram: «Ya estaba resuelta.» y no repite la acción", async () => {
    nota();
    expect((await publicarPropuesta(NOTA)).ok).toBe(true);
    blog.cambios = [];
    expect(await resolver(pedirNota("APROBAR"))).toEqual({ ok: false, texto: "Ya estaba resuelta." });
    expect(await resolver(pedirNota("DESCARTAR"))).toEqual({ ok: false, texto: "Ya estaba resuelta." });
    expect(blog.cambios).toEqual([]);
    expect(blog.borrados).toEqual([]);
    expect(estadoNota()).toBe("PUBLICADA");
  });

  it("el botón viejo de Telegram, después de resolver en pantalla, contesta «Ya estaba resuelta.»", async () => {
    nota();
    await resolver(pedirNota("APROBAR"));
    blog.cambios = [];
    const telegram = botApi();
    const canal = { botId: "1", botUsername: "b", chatId: "555", chatNombre: "Daniel", webhookSecretHash: "a".repeat(64), linkCode: null, linkCodeExpiresAt: null, linkedAt: "2026-11-07T12:00:00.000Z" };
    for (const data of [`pe:p:${NOTA}`, `pe:d:${NOTA}`]) {
      await procesarUpdateAgentes(canal, { tipo: "BOTON", callbackId: "cb", chatId: "555", deId: "555", messageId: "77", data }, { fetch: telegram.f, token: TOKEN });
    }
    expect(telegram.llamadas.map((l) => [l.metodo, l.cuerpo.text])).toEqual([
      ["answerCallbackQuery", "Ya estaba resuelta."],
      ["answerCallbackQuery", "Ya estaba resuelta."],
    ]);
    expect(blog.cambios).toEqual([]);
  });

  it("Cami no puede resolver la nota de Sabi", async () => {
    nota();
    expect(await resolver(pedirNota("APROBAR"), CAMI)).toEqual({ ok: false, texto: "Esto ya no está a tu cargo." });
    expect(estadoNota()).toBe("PENDIENTE");
    expect(api.llamadas).toEqual([]);
  });

  it("pendiente y de otra persona: «no está a tu cargo», nunca «ya estaba resuelta»", async () => {
    nota();
    B.agregar("fotofficeAgenteResponsable", { id: "r3", workspaceId: WS, agente: "VENDEDOR", userId: SABI, plazoHoras: null });
    B.agregar("fotofficeAgenteResponsable", { id: "r4", workspaceId: WS, agente: "SALUDOS", userId: SABI, plazoHoras: null });
    B.agregar("dnxContacto", { id: "c1", nombre: "Foto Club" });
    B.agregar("dnxVendedorModelo", { id: "mo1", grupo: "FOTOCLUB", asunto: "P", cuerpo: "x", indicaciones: "", landing: "x", creadoEn: AHORA });
    B.agregar("dnxVendedorHilo", { id: "h1", contactoId: "c1", grupo: "FOTOCLUB", token: "t", estado: "ESPERA_DANIEL", actualizadoEn: AHORA });
    B.agregar("client", { id: "cl1", workspaceId: WS, firstName: "Ana", lastName: "Ruiz", businessName: null });
    B.agregar("fotofficeSaludo", { id: "s1", workspaceId: WS, proyectoId: "p", clientId: "cl1", anio: 2026, tipo: "XV", texto: "Feliz", fechaEvento: AHORA, venceEn: new Date("2026-12-23T02:59:00.000Z"), creadoEn: AHORA, estado: "PENDIENTE" });
    for (const [agente, tipo, id] of [["PERIODISTA", "NOTA", NOTA], ["VENDEDOR", "MODELO", "mo1"], ["VENDEDOR", "RESPUESTA", "h1"], ["SALUDOS", "SALUDO", "s1"]] as const) {
      expect(await resolver({ agente, tipo, id, accion: "APROBAR" }, CAMI)).toEqual({ ok: false, texto: "Esto ya no está a tu cargo." });
    }
  });

  it("algo que no existe no está a su cargo", async () => {
    expect(await resolver(pedirNota("APROBAR"))).toEqual({ ok: false, texto: "Esto ya no está a tu cargo." });
  });
});

describe("resolverAprobacion: Vendedor", () => {
  beforeEach(() => {
    B.agregar("dnxContacto", { id: "c1", nombre: "Foto Club" });
    B.agregar("dnxVendedorModelo", { id: "mo1", grupo: "FOTOCLUB", asunto: "Propuesta", cuerpo: "x", indicaciones: "", landing: "x", creadoEn: AHORA });
    B.agregar("dnxVendedorHilo", { id: "h1", contactoId: "c1", grupo: "FOTOCLUB", token: "t", estado: "ESPERA_DANIEL", actualizadoEn: AHORA });
    B.agregar("fotofficeAgenteMensaje", { id: "am2", workspaceId: WS, agente: "VENDEDOR", refId: "hilo:h1", chatId: "900", messageId: 77, tipo: "PROPUESTA" });
  });
  const pedir = (tipo: "MODELO" | "RESPUESTA", accion: "APROBAR" | "CORREGIR" | "DESCARTAR", pedido?: string) =>
    ({ agente: "VENDEDOR" as const, tipo, id: tipo === "MODELO" ? "mo1" : "h1", accion, pedido });

  it("modelo: aprobar y descartar van al botón del Vendedor", async () => {
    const botonVendedor = vi.fn(async () => ({ ok: true, texto: "ok" }));
    await resolver(pedir("MODELO", "APROBAR"), DANIEL, { botonVendedor });
    await resolver(pedir("MODELO", "DESCARTAR"), DANIEL, { botonVendedor });
    expect(botonVendedor.mock.calls.map((c) => c[0 as never])).toEqual([{ accion: "APROBAR", id: "mo1", aprobadoPor: "Daniel" }, { accion: "DESCARTAR", id: "mo1" }]);
  });

  it("aprobar un modelo desde «Mi día» guarda el nombre de quien lo aprobó, no siempre «DANIEL»", async () => {
    B.agregar("fotofficeAgenteResponsable", { id: "r3", workspaceId: WS, agente: "VENDEDOR", userId: SABI, plazoHoras: null });
    const r = await resolver(pedir("MODELO", "APROBAR"), SABI);
    expect(r.ok).toBe(true);
    expect(B.datos.dnxVendedorModelo.find((m) => m.id === "mo1")).toMatchObject({ estado: "APROBADO", aprobadoPor: "Sabina" });
  });

  it("respuesta: aprobar es «Enviar», descartar es «Lo contesto yo», y saca los botones del hilo", async () => {
    const botonVendedor = vi.fn(async () => ({ ok: true, texto: "ok" }));
    await resolver(pedir("RESPUESTA", "APROBAR"), DANIEL, { botonVendedor });
    await resolver(pedir("RESPUESTA", "DESCARTAR"), DANIEL, { botonVendedor });
    expect(botonVendedor.mock.calls.map((c) => c[0 as never])).toEqual([{ accion: "ENVIAR", id: "h1" }, { accion: "YO", id: "h1" }]);
    expect(api.llamadas).toEqual([SACA_BOTONES, SACA_BOTONES]);
  });

  it("corregir llama a la corrección del modelo o del hilo", async () => {
    const corregirVendedor = vi.fn(async () => ({ ok: true, texto: "✍️ Versión nueva lista." }));
    await resolver(pedir("MODELO", "CORREGIR", "corto"), DANIEL, { corregirVendedor });
    await resolver(pedir("RESPUESTA", "CORREGIR", "amable"), DANIEL, { corregirVendedor });
    expect(corregirVendedor.mock.calls).toEqual([
      ["MODELO", "mo1", "corto", { destino: expect.any(Function) }],
      ["HILO", "h1", "amable", { destino: expect.any(Function) }],
    ]);
  });

  it("al corregir, la versión nueva va al Telegram de quien corrige (el respaldo), no al de la responsable", async () => {
    B.agregar("fotofficeAgenteResponsable", { id: "r3", workspaceId: WS, agente: "VENDEDOR", userId: SABI, plazoHoras: null });
    B.agregar("fotofficeTelegramPersona", { workspaceId: WS, userId: SABI, chatId: "900" });
    B.agregar("fotofficeTelegramPersona", { workspaceId: WS, userId: DANIEL, chatId: "555" });
    const corregirVendedor = vi.fn(async () => ({ ok: true, texto: "✍️ Versión nueva lista." }));
    // Con 48 horas de plazo, el modelo de hoy está vencido en tres días: ya le toca al respaldo.
    await resolverAprobacion(ctx(DANIEL), pedir("MODELO", "CORREGIR", "corto"), new Date("2026-12-25T15:00:00.000Z"), { corregirVendedor, telegram: { fetch: api.f } });
    const [, , , deps] = corregirVendedor.mock.calls[0] as unknown as [string, string, string, { destino: () => Promise<unknown> }];
    expect(await deps.destino()).toEqual({ token: TOKEN, chatId: "555" });
  });

  it("modelo o respuesta ya resueltos: «Ya estaba resuelta.»", async () => {
    await (B.prisma.dnxVendedorModelo as Modelo).updateMany({ where: { id: "mo1" }, data: { estado: "DESCARTADO" } });
    await (B.prisma.dnxVendedorHilo as Modelo).updateMany({ where: { id: "h1" }, data: { estado: "RESPONDIO" } });
    const botonVendedor = vi.fn();
    for (const tipo of ["MODELO", "RESPUESTA"] as const) {
      expect(await resolver(pedir(tipo, "APROBAR"), DANIEL, { botonVendedor })).toEqual({ ok: false, texto: "Ya estaba resuelta." });
    }
    expect(botonVendedor).not.toHaveBeenCalled();
  });

  it("las funciones del Vendedor contestan «Ya estaba resuelta.» a un botón viejo", async () => {
    await (B.prisma.dnxVendedorModelo as Modelo).updateMany({ where: { id: "mo1" }, data: { estado: "DESCARTADO" } });
    await (B.prisma.dnxVendedorHilo as Modelo).updateMany({ where: { id: "h1" }, data: { estado: "RESPONDIO" } });
    const { procesarBotonVendedor } = await import("../agentes/vendedor/modelos");
    for (const b of [{ accion: "APROBAR", id: "mo1" }, { accion: "DESCARTAR", id: "mo1" }, { accion: "ENVIAR", id: "h1" }, { accion: "YO", id: "h1" }] as const) {
      expect(await procesarBotonVendedor(b)).toEqual({ ok: false, texto: "Ya estaba resuelta." });
    }
  });
});

describe("resolverAprobacion: Saludos", () => {
  beforeEach(() => {
    B.agregar("fotofficeAgenteResponsable", { id: "r2", workspaceId: WS, agente: "SALUDOS", userId: CAMI, plazoHoras: null });
    B.agregar("client", { id: "cl1", workspaceId: WS, firstName: "Martina", lastName: "Ruiz", businessName: null });
    B.agregar("fotofficeSaludo", { id: "s1", workspaceId: WS, proyectoId: "p", clientId: "cl1", anio: 2026, tipo: "XV", texto: "Feliz", fechaEvento: AHORA, venceEn: new Date("2026-12-23T02:59:00.000Z"), creadoEn: AHORA, estado: "PENDIENTE" });
  });
  const pedir = { agente: "SALUDOS" as const, tipo: "SALUDO" as const, id: "s1", accion: "APROBAR" as const };

  it("por omisión usa el agente de Saludos: aprueba (sin teléfono, avisa que va a mano)", async () => {
    expect(await resolver(pedir, CAMI)).toEqual({ ok: true, texto: "No tiene teléfono cargado: copiá el saludo y mandalo a mano." });
    expect(B.datos.fotofficeSaludo[0]).toMatchObject({ estado: "APROBADO", resueltoPor: CAMI });
  });

  it("con el agente, le pasa quién resolvió y devuelve el enlace para abrir", async () => {
    const saludo = vi.fn(async () => ({ ok: true, texto: "Listo", abrir: "https://wa.me/54" }));
    expect(await resolver(pedir, CAMI, { saludo })).toEqual({ ok: true, texto: "Listo", abrir: "https://wa.me/54" });
    expect(saludo).toHaveBeenCalledWith("s1", "APROBAR", { userId: CAMI, pedido: undefined });
  });

  it("si el respaldo corrige un saludo vencido, la versión nueva va a su Telegram y no al de la responsable", async () => {
    B.agregar("fotofficeTelegramPersona", { workspaceId: WS, userId: CAMI, chatId: "901" });
    B.agregar("fotofficeTelegramPersona", { workspaceId: WS, userId: DANIEL, chatId: "555" });
    const redactar = vi.fn(async () => ({ ok: true as const, texto: "Feliz, más corto" }));
    const saludo: NonNullable<Parameters<typeof resolver>[2]>["saludo"] = (id, accion, d, dd) =>
      resolverSaludo(id, accion, d, { ...dd, redactar, telegram: { fetch: api.f } });
    const despues = new Date("2026-12-23T15:00:00.000Z");
    const r = await resolverAprobacion(ctx(DANIEL), { ...pedir, accion: "CORREGIR", pedido: "más corto" }, despues, { saludo, telegram: { fetch: api.f } });
    expect(r.ok).toBe(true);
    expect(api.llamadas.filter((l) => l.metodo === "sendMessage").map((l) => l.cuerpo.chat_id)).toEqual(["555"]);
  });

  it("saludo ya resuelto: «Ya estaba resuelta.»", async () => {
    await (B.prisma.fotofficeSaludo as Modelo).updateMany({ where: { id: "s1" }, data: { estado: "APROBADO" } });
    expect(await resolver(pedir, CAMI)).toEqual({ ok: false, texto: "Ya estaba resuelta." });
  });
});

describe("resolverAprobacion: Cobranzas", () => {
  beforeEach(() => {
    B.agregar("fotofficeAgenteResponsable", { id: "r3", workspaceId: WS, agente: "COBRANZAS", userId: CAMI, plazoHoras: null });
    B.agregar("client", { id: "cl1", workspaceId: WS, firstName: "Ana", lastName: "Pérez", businessName: null, phone: null });
    B.agregar("fotofficePedido", { id: "pe1", workspaceId: WS, number: "N1", clientId: "cl1", status: "CONFIRMADO", items: [], totals: {}, totalArs: "0", createdAt: AHORA });
    B.agregar("fotofficePedidoCuota", { id: "q1", workspaceId: WS, pedidoId: "pe1", position: 1, dueDate: new Date("2026-12-10T00:00:00.000Z"), amountArs: "150000.00", suggestedMethod: null });
    B.agregar("fotofficeCobroAjustes", { workspaceId: WS, alias: "dnx.estudio", cbuCvu: null, titular: "Daniel Cuart" });
    B.agregar("fotofficeCobranza", {
      id: "cob1", workspaceId: WS, pedidoId: "pe1", cuotaIds: ["q1"], montoArs: "150000.00", vencimientoBase: new Date("2026-12-10T00:00:00.000Z"), paso: 1,
      texto: "", estado: "PENDIENTE", venceEn: new Date("2026-12-24T15:00:00.000Z"), creadaEn: AHORA,
    });
    B.agregar("fotofficeAgenteMensaje", { id: "am9", workspaceId: WS, agente: "COBRANZAS", refId: "cob1", chatId: "901", messageId: 78, tipo: "PROPUESTA" });
  });
  const pedir = { agente: "COBRANZAS" as const, tipo: "COBRANZA" as const, id: "cob1", accion: "APROBAR" as const };

  it("por omisión usa el agente de Cobranzas: sin WhatsApp, queda enviada y trae el mensaje para copiar", async () => {
    const r = await resolver(pedir, CAMI);
    expect(r).toMatchObject({ ok: true, texto: "No tiene teléfono cargado: copiá el mensaje y mandalo por otro lado." });
    expect(r.copiar).toMatch(/^Monto a transferir: \$150\.000/);
    expect(r.copiar).not.toContain("Plantilla de Meta");
    expect(B.datos.fotofficeCobranza[0]).toMatchObject({ estado: "ENVIADA", resueltaPor: CAMI });
    expect(api.llamadas).toContainEqual({ metodo: "editMessageReplyMarkup", cuerpo: { chat_id: "901", message_id: 78, reply_markup: { inline_keyboard: [] } } });
  });

  it("con el agente, le pasa quién resolvió y el pedido de corrección; el texto para copiar pasa al resultado", async () => {
    const cobranza = vi.fn(async () => ({ ok: true, texto: "Listo", copiar: "Hola Ana" }));
    expect(await resolver(pedir, CAMI, { cobranza })).toEqual({ ok: true, texto: "Listo", copiar: "Hola Ana" });
    expect(cobranza).toHaveBeenCalledWith("cob1", "APROBAR", { userId: CAMI, pedido: undefined });
    await resolver({ ...pedir, accion: "CORREGIR", pedido: "más corto" }, CAMI, { cobranza });
    expect(cobranza).toHaveBeenLastCalledWith("cob1", "CORREGIR", { userId: CAMI, pedido: "más corto" }, { destino: expect.any(Function) });
  });

  it("Sabi no puede resolver el reclamo de Cami", async () => {
    expect(await resolver(pedir, SABI)).toEqual({ ok: false, texto: "Esto ya no está a tu cargo." });
  });

  it("reclamo ya resuelto: «Ya estaba resuelta.»", async () => {
    await (B.prisma.fotofficeCobranza as Modelo).updateMany({ where: { id: "cob1" }, data: { estado: "DESCARTADA" } });
    expect(await resolver(pedir, CAMI)).toEqual({ ok: false, texto: "Ya estaba resuelta." });
  });
});

describe("resolverAprobacion: seguimiento de consultas", () => {
  const AHORA_S = AHORA;
  beforeEach(() => {
    B.agregar("client", { id: "cl9", workspaceId: WS, firstName: "Laura", lastName: "Gómez", businessName: null, phone: null });
    B.agregar("serviceSalesLead", { id: "l9", workspaceId: WS, name: "L", status: "QUOTED", createdAt: AHORA_S });
    B.agregar("fotofficeConsulta", { id: "fc9", workspaceId: WS, leadId: "l9", clientId: "cl9", categoryId: "c", createdAt: AHORA_S, vendedoraUserId: CAMI });
    B.agregar("fotofficePresupuesto", { id: "p9", workspaceId: WS, consultaLeadId: "l9", clientId: "cl9", status: "ENVIADO", currentVersionId: "v9", acceptedVersionId: null, validUntil: null, createdAt: AHORA_S });
    B.agregar("fotofficePresupuestoVersion", { id: "v9", workspaceId: WS, presupuestoId: "p9", number: 1, items: [], totals: {}, sentAt: new Date("2026-12-18T15:00:00.000Z") });
    B.agregar("fotofficeWorkspaceBranding", { workspaceId: WS, publicSlug: "dnx" });
    B.agregar("fotofficeSeguimiento", {
      id: "seg1", workspaceId: WS, consultaLeadId: "l9", presupuestoId: "p9", versionId: "v9", duenaUserId: CAMI, paso: 3, texto: "",
      dia: new Date("2026-12-22T00:00:00.000Z"), venceEn: new Date("2026-12-24T15:00:00.000Z"), creadaEn: AHORA_S,
    });
    B.agregar("fotofficeAgenteMensaje", { id: "am10", workspaceId: WS, agente: "SEGUIMIENTO", refId: "seg1", chatId: "901", messageId: 79, tipo: "PROPUESTA" });
    vi.stubEnv("PRESUPUESTO_TOKEN_SECRET", "clave-de-prueba");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.fotoffice.test");
  });
  const pedir = { agente: "SEGUIMIENTO" as const, tipo: "SEGUIMIENTO" as const, id: "seg1" };
  const SACA = { metodo: "editMessageReplyMarkup", cuerpo: { chat_id: "901", message_id: 79, reply_markup: { inline_keyboard: [] } } };

  it("delega en el agente, con el motivo para «perdida», y saca los botones", async () => {
    const seguimiento = vi.fn(async () => ({ ok: true, texto: "Marcada como perdida." }));
    expect(await resolver({ ...pedir, accion: "PERDIDA", motivoId: "m1" }, CAMI, { seguimiento })).toEqual({ ok: true, texto: "Marcada como perdida." });
    expect(seguimiento).toHaveBeenCalledWith("seg1", "PERDIDA", { userId: CAMI, pedido: undefined, motivoId: "m1" }, {});
    expect(api.llamadas).toEqual([SACA]);
  });

  it("al corregir pasa el pedido y el chat de quien corrige, sin tocar los botones", async () => {
    B.agregar("fotofficeTelegramPersona", { workspaceId: WS, userId: CAMI, chatId: "901" });
    const seguimiento = vi.fn(async () => ({ ok: true, texto: "Listo" }));
    await resolver({ ...pedir, accion: "CORREGIR", pedido: "más corto" }, CAMI, { seguimiento });
    expect(seguimiento).toHaveBeenCalledWith("seg1", "CORREGIR", { userId: CAMI, pedido: "más corto", motivoId: undefined }, { chat: { token: TOKEN, chatId: "901" } });
    expect(api.llamadas).toEqual([]);
  });

  it("por omisión usa el agente de Seguimiento (posponer)", async () => {
    const r = await resolver({ ...pedir, accion: "POSPONER" }, CAMI);
    expect(r.ok).toBe(true);
    expect(B.datos.fotofficeSeguimiento[0]).toMatchObject({ estado: "POSPUESTA", resueltaPor: CAMI });
  });

  it("de otra persona: no; ya resuelta: lo dice", async () => {
    const seguimiento = vi.fn();
    expect(await resolver({ ...pedir, accion: "POSPONER" }, SABI, { seguimiento })).toEqual({ ok: false, texto: "Esto ya no está a tu cargo." });
    await (B.prisma.fotofficeSeguimiento as Modelo).updateMany({ where: { id: "seg1" }, data: { estado: "DESCARTADA" } });
    expect(await resolver({ ...pedir, accion: "POSPONER" }, CAMI, { seguimiento })).toEqual({ ok: false, texto: "Ya estaba resuelta." });
    expect(seguimiento).not.toHaveBeenCalled();
  });

  it("«posponer» y «perdida» no existen para los demás agentes: no hacen nada", async () => {
    nota();
    const descartar = vi.fn();
    for (const accion of ["POSPONER", "PERDIDA"] as const) {
      expect((await resolver({ agente: "PERIODISTA", tipo: "NOTA", id: NOTA, accion }, SABI, { descartar })).ok).toBe(false);
    }
    expect(descartar).not.toHaveBeenCalled();
    expect(estadoNota()).toBe("PENDIENTE");
  });
});

describe("resolverAprobacion: propuesta de compra (Stock)", () => {
  function compra(estado: string, extra: Record<string, unknown> = {}) {
    B.agregar("fotofficeAgenteResponsable", { id: "r-stock", workspaceId: WS, agente: "STOCK", userId: SABI, plazoHoras: null });
    B.agregar("product", { id: "sobres", workspaceId: WS, name: "Sobres 19x24", costArs: "150.00", tracksStock: true, isActive: true });
    B.agregar("fotofficePropuestaCompra", {
      id: "pc1", workspaceId: WS, semana: new Date("2026-12-21T00:00:00.000Z"), estado, urgente: false, resumen: "Faltan sobres.", notaDaniel: null, sinConteo: false,
      venceEn: new Date(AHORA.getTime() + 30 * 3_600_000), creadaEn: new Date(AHORA.getTime() - 3_600_000), ...extra,
    });
    B.agregar("fotofficePropuestaCompraRenglon", { id: "rc1", propuestaId: "pc1", productId: "sobres", cantidad: 200, porque: "Se terminó." });
    B.agregar("fotofficeAgenteMensaje", { id: "am-c", workspaceId: WS, agente: "STOCK", refId: "compra:pc1", chatId: "555", messageId: 60, tipo: "PROPUESTA" });
  }
  const pedir = (accion: "APROBAR" | "CORREGIR" | "DESCARTAR", pedido?: string) => ({ agente: "STOCK" as const, tipo: "COMPRA" as const, id: "pc1", accion, pedido });
  const comoDaniel = (p: ReturnType<typeof pedir>) => resolverAprobacion({ ...ctx(DANIEL), esAdmin: true }, p, AHORA, { telegram: { fetch: api.f } });
  const estado = () => B.datos.fotofficePropuestaCompra[0]!.estado;

  it("Daniel aprueba desde «Mi día» y se sacan los botones de su Telegram", async () => {
    compra("PENDIENTE_DANIEL");
    expect(await comoDaniel(pedir("APROBAR"))).toMatchObject({ ok: true });
    expect(estado()).toBe("APROBADA");
    expect(api.llamadas.filter((l) => l.metodo === "editMessageReplyMarkup").map((l) => l.cuerpo.message_id)).toEqual([60]);
  });

  it("Daniel corrige con su nota: vuelve a Sabi", async () => {
    compra("PENDIENTE_DANIEL");
    expect(await comoDaniel(pedir("CORREGIR", "  menos sobres  "))).toMatchObject({ ok: true });
    expect(B.datos.fotofficePropuestaCompra[0]).toMatchObject({ estado: "PENDIENTE_SABI", notaDaniel: "menos sobres" });
  });

  it("Sabi no la puede aprobar ni ve la de Daniel; puede descartar la suya", async () => {
    compra("PENDIENTE_DANIEL");
    expect(await resolverAprobacion(ctx(SABI), pedir("APROBAR"), AHORA, { telegram: { fetch: api.f } })).toEqual({ ok: false, texto: "Esto ya no está a tu cargo." });
    expect(estado()).toBe("PENDIENTE_DANIEL");
    B.datos.fotofficePropuestaCompra[0]!.estado = "PENDIENTE_SABI";
    expect(await resolverAprobacion(ctx(SABI), pedir("APROBAR"), AHORA, { telegram: { fetch: api.f } })).toMatchObject({ ok: false });
    expect(estado()).toBe("PENDIENTE_SABI");
    expect(await resolverAprobacion(ctx(SABI), pedir("DESCARTAR"), AHORA, { telegram: { fetch: api.f } })).toMatchObject({ ok: true });
    expect(estado()).toBe("DESCARTADA");
  });

  it("le dice a `resolverCompra` si quien descarta es Daniel (para avisarle sólo cuando descarta Sabi)", async () => {
    compra("PENDIENTE_SABI");
    const resolverCompra = vi.fn(async () => ({ ok: true, texto: "listo" }));
    await resolverAprobacion(ctx(SABI), pedir("DESCARTAR"), AHORA, { telegram: { fetch: api.f }, compra: resolverCompra });
    expect(resolverCompra).toHaveBeenLastCalledWith("pc1", "DESCARTAR", { userId: SABI, workspaceId: WS, esAdmin: false }, { telegram: { fetch: api.f } });
    B.datos.fotofficePropuestaCompra[0]!.estado = "PENDIENTE_DANIEL";
    await resolverAprobacion({ ...ctx(DANIEL), esAdmin: true }, pedir("DESCARTAR"), AHORA, { telegram: { fetch: api.f }, compra: resolverCompra });
    expect(resolverCompra).toHaveBeenLastCalledWith("pc1", "DESCARTAR", { userId: DANIEL, workspaceId: WS, esAdmin: true }, { telegram: { fetch: api.f } });
  });

  it("Cami no puede tocarla; ya resuelta lo dice", async () => {
    compra("PENDIENTE_SABI");
    expect(await resolverAprobacion(ctx(CAMI), pedir("DESCARTAR"), AHORA, { telegram: { fetch: api.f } })).toEqual({ ok: false, texto: "Esto ya no está a tu cargo." });
    B.datos.fotofficePropuestaCompra[0]!.estado = "APROBADA";
    expect(await comoDaniel(pedir("DESCARTAR"))).toEqual({ ok: false, texto: "Ya estaba resuelta." });
  });
});
