import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { sql: (strings: readonly string[], ...values: unknown[]) => ({ strings, values }) } }));
vi.mock("@repo/dnx-bot", () => ({ Anthropic: class {} }));

const S = await import("./compra-servidor");
const { consumo28PorProducto } = await import("../../stock/avisos-servidor");
const { escribirCanal, CLAVE_CANAL_AGENTES } = await import("../canal-reglas");
type Redactar = import("./redactor").RedactarCompra;
type ClienteClaude = import("../claude").ClienteClaude;

const WS = "ws-1";
const SABI = 20;
const TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";
const ar = (s: string) => new Date(`${s}-03:00`);
const dia = (s: string) => new Date(`${s}T00:00:00.000Z`);
const LUNES = ar("2027-01-04T10:00:00");
const MARTES_1230 = ar("2027-01-05T12:30:00");
const SEMANA = dia("2027-01-04");

function botApi(ok = true) {
  const llamadas: { metodo: string; cuerpo: Record<string, unknown> }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    llamadas.push({ metodo: String(url).split("/").pop()!, cuerpo: JSON.parse(String(init?.body ?? "{}")) });
    if (!ok) return new Response(JSON.stringify({ ok: false, error_code: 400, description: "Bad Request" }), { status: 400 });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 70 + llamadas.length } }), { status: 200 });
  }) as typeof fetch;
  return { f, llamadas };
}
let api = botApi();
const mensajes = (chat: string) => api.llamadas.filter((l) => l.metodo === "sendMessage" && l.cuerpo.chat_id === chat);

/** Un redactor falso que anota con qué lo llamaron. */
function redactorFalso(respuesta: Awaited<ReturnType<Redactar>> | ((e: Parameters<Redactar>[0]) => Awaited<ReturnType<Redactar>>)) {
  const llamadas: Parameters<Redactar>[0][] = [];
  const redactar: Redactar = async (e) => {
    llamadas.push(e);
    return typeof respuesta === "function" ? respuesta(e) : respuesta;
  };
  return { redactar, llamadas };
}
let falla = redactorFalso({ ok: false, motivo: "sin clave" });
const deps = (extra: Record<string, unknown> = {}) => ({ telegram: { fetch: api.f }, redactar: falla.redactar, ...extra });

function producto(id: string, name: string, stockQty: number, extra: Record<string, unknown> = {}) {
  B.agregar("product", { id, workspaceId: WS, name, stockQty, minStockQty: null, preferredProveedorId: null, costArs: null, isActive: true, tracksStock: true, kind: "INSUMO", ...extra });
}

function movimiento(productId: string, qty: number, reason: string, cuando: Date, extra: Record<string, unknown> = {}) {
  B.agregar("stockMovement", { workspaceId: WS, productId, qty, reason, sourceModule: null, sourceRef: null, createdAt: cuando, ...extra });
}

const propuestas = () => B.datos.fotofficePropuestaCompra.filter((p) => p.workspaceId === WS);
const renglonesDe = (id: unknown) => B.datos.fotofficePropuestaCompraRenglon.filter((r) => r.propuestaId === id);

beforeEach(() => {
  B.vaciar();
  api = botApi();
  falla = redactorFalso({ ok: false, motivo: "sin clave" });
  vi.stubEnv("FOTOFFICE_PERIODISTA_WORKSPACE_ID", WS);
  vi.stubEnv("TELEGRAM_AGENTES_BOT_TOKEN", TOKEN);
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://fotoffice.test");
  B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, encendido: true, encendidoDesde: dia("2026-12-20"), respaldoUserId: 2, agentesEncendido: true });
  B.agregar("workspaceMembership", { id: "m20", workspaceId: WS, userId: SABI });
  B.agregar("user", { id: SABI, name: "Sabina Gómez", email: "sabi@ejemplo.com" });
  B.agregar("fotofficeAgenteResponsable", { workspaceId: WS, agente: "STOCK", userId: SABI, plazoHoras: null });
  B.agregar("fotofficeTelegramPersona", { workspaceId: WS, userId: SABI, chatId: "901" });
  B.agregar("systemSettings", {
    key: CLAVE_CANAL_AGENTES,
    value: escribirCanal({ botId: "1", botUsername: "bot", chatId: "555", chatNombre: null, linkedAt: null, webhookSecretHash: "a".repeat(64), linkCode: null, linkCodeExpiresAt: null }),
  });
  B.agregar("fotofficeProveedor", { id: "fotolag", workspaceId: WS, name: "Fotolag" });
  // Kodak: 90 copias y se gastan 280 en 4 semanas (10 por día): alcanza para 9 días, el proveedor tarda 3.
  producto("kodak", "Kit Kodak 305 6R", 90, { preferredProveedorId: "fotolag", costArs: "250000.00" });
  B.agregar("fotofficeInsumo", { workspaceId: WS, productId: "kodak", unidad: "copias", unidadCompra: "Kit 305 6R", unidadesPorCompra: 640, demoraDias: 3 });
  movimiento("kodak", -280, "CONSUMO", ar("2026-12-20T10:00:00"));
  // Sobres: debajo del mínimo y sin consumo.
  producto("sobres", "Sobres 19x24", 340, { minStockQty: 400 });
  B.agregar("fotofficeInsumo", { workspaceId: WS, productId: "sobres", unidad: "sobres", unidadCompra: "Paquete de 100", unidadesPorCompra: 100, demoraDias: null });
  // Un producto quieto y sin mínimo: no entra.
  producto("quieto", "Álbum viejo", 5);
});

describe("prepararPropuestaCompra: cuándo", () => {
  it("el lunes sin conteo no crea", async () => {
    expect(await S.prepararPropuestaCompra(WS, LUNES, deps())).toEqual({ creada: false, urgente: false });
    expect(propuestas()).toHaveLength(0);
    expect(falla.llamadas).toHaveLength(0);
  });

  it("el martes 12:30 crea con sinConteo, en PENDIENTE_SABI, vence en 48 h y avisa a Sabi con «Ver en Mi día»", async () => {
    expect(await S.prepararPropuestaCompra(WS, MARTES_1230, deps())).toEqual({ creada: true, urgente: false });
    const [p] = propuestas();
    expect(p).toMatchObject({ semana: SEMANA, urgente: false, estado: "PENDIENTE_SABI", sinConteo: true, venceEn: new Date(MARTES_1230.getTime() + 48 * 3_600_000) });
    expect(p!.resumen).toBe("Sin conteo esta semana: los números son los del sistema.\nCompras de esta semana: 2 renglones");
    const r = renglonesDe(p!.id);
    expect(r.map((x) => [x.productId, x.cantidad, x.unidadCompra, x.proveedorId])).toEqual([
      ["kodak", 640, "Kit 305 6R", "fotolag"],
      ["sobres", 100, "Paquete de 100", null],
    ]);
    // Con Claude caído va el porqué del código.
    expect(r[0]!.porque).toBe("Te alcanza para 9 días y el proveedor tarda 3.");
    expect(r[1]!.porque).toBe("Está debajo del mínimo (340 de 400). Sin consumo para calcular: decidí vos la cantidad.");

    const [aviso] = mensajes("901");
    expect(aviso!.cuerpo.text).toContain("Propuesta de compra de esta semana: 2 renglones.");
    expect(aviso!.cuerpo.reply_markup).toEqual({ inline_keyboard: [[{ text: "Ver en Mi día", url: "https://fotoffice.test/mi-dia" }]] });
    expect(B.datos.fotofficeAgenteMensaje).toEqual([expect.objectContaining({ agente: "STOCK", refId: `compra:${p!.id}`, chatId: "901", tipo: "PROPUESTA" })]);
  });

  it("el martes antes de las 12:00 sin conteo no crea; el lunes con el conteo hecho sí, sin la aclaración", async () => {
    expect((await S.prepararPropuestaCompra(WS, ar("2027-01-05T11:59:00"), deps())).creada).toBe(false);
    B.agregar("fotofficeConteoStock", { id: "c1", workspaceId: WS, semana: SEMANA, estado: "HECHO", hechoEn: ar("2027-01-04T09:30:00") });
    expect(await S.prepararPropuestaCompra(WS, LUNES, deps())).toEqual({ creada: true, urgente: false });
    expect(propuestas()[0]).toMatchObject({ sinConteo: false, resumen: "Compras de esta semana: 2 renglones" });
  });

  it("dos llamadas en la misma semana crean una sola (y no vuelven a llamar a Claude)", async () => {
    await S.prepararPropuestaCompra(WS, MARTES_1230, deps());
    expect(await S.prepararPropuestaCompra(WS, ar("2027-01-05T12:45:00"), deps())).toEqual({ creada: false, urgente: false });
    expect(await S.prepararPropuestaCompra(WS, ar("2027-01-07T09:00:00"), deps())).toEqual({ creada: false, urgente: false });
    expect(propuestas()).toHaveLength(1);
    expect(falla.llamadas).toHaveLength(1);
    expect(mensajes("901")).toHaveLength(1);
  });

  it("si otra corrida la guarda mientras Claude redacta, no se duplica ni avisa", async () => {
    const carrera = redactorFalso(() => {
      B.agregar("fotofficePropuestaCompra", { workspaceId: WS, semana: SEMANA, urgente: false, estado: "PENDIENTE_SABI", resumen: "otra", sinConteo: true, venceEn: MARTES_1230, creadaEn: MARTES_1230 });
      return { ok: false, motivo: "x" };
    });
    expect(await S.prepararPropuestaCompra(WS, MARTES_1230, deps({ redactar: carrera.redactar }))).toEqual({ creada: false, urgente: false });
    expect(propuestas()).toHaveLength(1);
    expect(B.datos.fotofficePropuestaCompraRenglon).toHaveLength(0);
    expect(mensajes("901")).toHaveLength(0);
  });

  it("sin renglones no crea nada", async () => {
    B.datos.product.find((p) => p.id === "kodak")!.stockQty = 5000;
    B.datos.product.find((p) => p.id === "sobres")!.stockQty = 500;
    expect((await S.prepararPropuestaCompra(WS, MARTES_1230, deps())).creada).toBe(false);
    expect(propuestas()).toHaveLength(0);
  });

  it("sin responsable de Stock no crea", async () => {
    B.datos.fotofficeAgenteResponsable = [];
    expect((await S.prepararPropuestaCompra(WS, MARTES_1230, deps())).creada).toBe(false);
  });

  it("si Telegram falla, la propuesta queda guardada", async () => {
    api = botApi(false);
    expect(await S.prepararPropuestaCompra(WS, MARTES_1230, deps())).toEqual({ creada: true, urgente: false });
    expect(propuestas()).toHaveLength(1);
    expect(B.datos.fotofficeAgenteMensaje).toHaveLength(0);
  });
});

describe("prepararPropuestaCompra: urgente", () => {
  beforeEach(() => {
    // 30 copias a 10 por día: 3 días, menos que la demora (3) + 2.
    B.datos.product.find((p) => p.id === "kodak")!.stockQty = 30;
  });

  it("un jueves, sin otra abierta, arma la urgente sólo con lo urgente", async () => {
    const jueves = ar("2027-01-07T09:00:00");
    // La semanal ya salió y se resolvió.
    B.agregar("fotofficePropuestaCompra", { workspaceId: WS, semana: SEMANA, urgente: false, estado: "APROBADA", resumen: "", venceEn: jueves, creadaEn: ar("2027-01-05T12:30:00") });
    expect(await S.prepararPropuestaCompra(WS, jueves, deps())).toEqual({ creada: true, urgente: true });
    const p = propuestas().find((x) => x.urgente)!;
    expect(p).toMatchObject({ semana: SEMANA, estado: "PENDIENTE_SABI", sinConteo: false, resumen: "Compra urgente: 1 renglón" });
    expect(renglonesDe(p.id).map((r) => r.productId)).toEqual(["kodak"]);
    expect(mensajes("901")[0]!.cuerpo.text).toContain("Compra urgente: 1 renglón.");
    // Una sola por semana.
    expect((await S.prepararPropuestaCompra(WS, ar("2027-01-07T09:15:00"), deps())).creada).toBe(false);
  });

  it("con una propuesta abierta no arma la urgente", async () => {
    B.agregar("fotofficePropuestaCompra", { workspaceId: WS, semana: dia("2026-12-28"), urgente: false, estado: "PENDIENTE_DANIEL", resumen: "", venceEn: new Date(LUNES.getTime() + 48 * 3_600_000), creadaEn: ar("2026-12-29T12:30:00") });
    expect((await S.prepararPropuestaCompra(WS, LUNES, deps())).creada).toBe(false);
    expect(falla.llamadas).toHaveLength(0);
  });

  it("una en manos de Daniel ya vencida no frena la urgente, y sus productos se pueden volver a proponer", async () => {
    B.agregar("fotofficePropuestaCompra", { id: "vieja", workspaceId: WS, semana: dia("2026-12-28"), urgente: false, estado: "PENDIENTE_DANIEL", resumen: "", venceEn: new Date(LUNES.getTime() - 3_600_000), creadaEn: ar("2026-12-29T12:30:00") });
    B.agregar("fotofficePropuestaCompraRenglon", { propuestaId: "vieja", productId: "kodak", cantidad: 640 });
    B.agregar("fotofficeAgenteMensaje", { workspaceId: WS, agente: "STOCK", refId: "compra:vieja", chatId: "555", messageId: 60, tipo: "PROPUESTA" });
    expect(await S.prepararPropuestaCompra(WS, LUNES, deps())).toEqual({ creada: true, urgente: true });
    expect(api.llamadas.filter((l) => l.metodo === "editMessageReplyMarkup").map((l) => l.cuerpo.message_id)).toEqual([60]);
    const p = propuestas().find((x) => x.id !== "vieja")!;
    expect(renglonesDe(p.id).map((r) => r.productId)).toContain("kodak");
    // Antes de crear la urgente, la vieja quedó VENCIDA (sus renglones, como estaban): nunca dos abiertas con Kodak.
    expect(propuestas().find((x) => x.id === "vieja")).toMatchObject({ estado: "VENCIDA", resueltaEn: LUNES });
    expect(renglonesDe("vieja").map((r) => r.estado ?? "PROPUESTO")).toEqual(["PROPUESTO"]);
  });

  it("si no sale la urgente, la de Daniel vencida no se toca", async () => {
    B.agregar("fotofficePropuestaCompra", { id: "vieja", workspaceId: WS, semana: dia("2026-12-28"), urgente: true, estado: "PENDIENTE_DANIEL", resumen: "", venceEn: new Date(LUNES.getTime() - 3_600_000), creadaEn: ar("2026-12-29T12:30:00") });
    B.agregar("fotofficePropuestaCompra", { id: "esta", workspaceId: WS, semana: SEMANA, urgente: true, estado: "DESCARTADA", resumen: "", venceEn: LUNES, creadaEn: LUNES });
    expect((await S.prepararPropuestaCompra(WS, LUNES, deps())).creada).toBe(false);
    expect(propuestas().find((x) => x.id === "vieja")!.estado).toBe("PENDIENTE_DANIEL");
  });

  it("con otra abierta en manos de Sabi, la de Daniel vencida no se cierra ni sale la urgente", async () => {
    B.agregar("fotofficePropuestaCompra", { id: "vieja", workspaceId: WS, semana: dia("2026-12-28"), urgente: false, estado: "PENDIENTE_DANIEL", resumen: "", venceEn: new Date(LUNES.getTime() - 3_600_000), creadaEn: ar("2026-12-29T12:30:00") });
    B.agregar("fotofficePropuestaCompra", { id: "sabi", workspaceId: WS, semana: dia("2026-12-21"), urgente: true, estado: "PENDIENTE_SABI", resumen: "", venceEn: new Date(LUNES.getTime() + 3_600_000), creadaEn: ar("2026-12-22T12:30:00") });
    expect((await S.prepararPropuestaCompra(WS, LUNES, deps())).creada).toBe(false);
    expect(propuestas().find((x) => x.id === "vieja")!.estado).toBe("PENDIENTE_DANIEL");
  });

  it("una VENCIDA no frena la urgente", async () => {
    B.agregar("fotofficePropuestaCompra", { id: "vieja", workspaceId: WS, semana: dia("2026-12-28"), urgente: false, estado: "VENCIDA", resumen: "", venceEn: new Date(LUNES.getTime() + 48 * 3_600_000), creadaEn: ar("2026-12-29T12:30:00") });
    B.agregar("fotofficePropuestaCompraRenglon", { propuestaId: "vieja", productId: "kodak", cantidad: 640 });
    expect(await S.prepararPropuestaCompra(WS, LUNES, deps())).toEqual({ creada: true, urgente: true });
  });

  it("lo que ya está pedido y no llegó no se vuelve a proponer", async () => {
    B.agregar("fotofficePropuestaCompra", { id: "vieja", workspaceId: WS, semana: dia("2026-12-28"), urgente: false, estado: "APROBADA", resumen: "", venceEn: LUNES, creadaEn: ar("2026-12-29T12:30:00") });
    B.agregar("fotofficePropuestaCompraRenglon", { propuestaId: "vieja", productId: "kodak", cantidad: 640, estado: "PEDIDO", pedidoEn: ar("2027-01-03T10:00:00") });
    expect((await S.prepararPropuestaCompra(WS, LUNES, deps())).creada).toBe(false);
  });

  it("un pedido de hace más de 45 días que nunca llegó ya no frena", async () => {
    B.agregar("fotofficePropuestaCompra", { id: "vieja", workspaceId: WS, semana: dia("2026-11-16"), urgente: false, estado: "APROBADA", resumen: "", venceEn: LUNES, creadaEn: ar("2026-11-17T12:30:00") });
    B.agregar("fotofficePropuestaCompraRenglon", { propuestaId: "vieja", productId: "kodak", cantidad: 640, estado: "PEDIDO", pedidoEn: ar("2026-11-18T10:00:00") });
    expect(await S.prepararPropuestaCompra(WS, LUNES, deps())).toEqual({ creada: true, urgente: true });
  });
});

describe("prepararPropuestaCompra: lo que ya está en una propuesta abierta", () => {
  it("con la de la semana pasada en PENDIENTE_DANIEL con Kodak, la semanal del martes no lleva Kodak", async () => {
    B.agregar("fotofficePropuestaCompra", { id: "pasada", workspaceId: WS, semana: dia("2026-12-28"), urgente: false, estado: "PENDIENTE_DANIEL", resumen: "", venceEn: new Date(MARTES_1230.getTime() + 48 * 3_600_000), creadaEn: ar("2026-12-29T12:30:00") });
    B.agregar("fotofficePropuestaCompraRenglon", { propuestaId: "pasada", productId: "kodak", cantidad: 640 });
    expect(await S.prepararPropuestaCompra(WS, MARTES_1230, deps())).toEqual({ creada: true, urgente: false });
    const p = propuestas().find((x) => x.id !== "pasada")!;
    expect(renglonesDe(p.id).map((r) => r.productId)).toEqual(["sobres"]);
  });

  it("con la de Daniel ya vencida con Kodak, la semanal igual deja Kodak afuera (y no la cierra)", async () => {
    B.agregar("fotofficePropuestaCompra", { id: "pasada", workspaceId: WS, semana: dia("2026-12-28"), urgente: false, estado: "PENDIENTE_DANIEL", resumen: "", venceEn: new Date(MARTES_1230.getTime() - 3_600_000), creadaEn: ar("2026-12-29T12:30:00") });
    B.agregar("fotofficePropuestaCompraRenglon", { propuestaId: "pasada", productId: "kodak", cantidad: 640 });
    expect(await S.prepararPropuestaCompra(WS, MARTES_1230, deps())).toEqual({ creada: true, urgente: false });
    const p = propuestas().find((x) => x.id !== "pasada")!;
    expect(renglonesDe(p.id).map((r) => r.productId)).toEqual(["sobres"]);
    expect(propuestas().find((x) => x.id === "pasada")!.estado).toBe("PENDIENTE_DANIEL");
  });

  it("con una urgente abierta con Kodak, la semanal la deja afuera", async () => {
    B.agregar("fotofficePropuestaCompra", { id: "urg", workspaceId: WS, semana: SEMANA, urgente: true, estado: "PENDIENTE_SABI", resumen: "", venceEn: MARTES_1230, creadaEn: LUNES });
    B.agregar("fotofficePropuestaCompraRenglon", { propuestaId: "urg", productId: "kodak", cantidad: 640 });
    expect((await S.prepararPropuestaCompra(WS, MARTES_1230, deps())).creada).toBe(true);
    const p = propuestas().find((x) => !x.urgente)!;
    expect(renglonesDe(p.id).map((r) => r.productId)).toEqual(["sobres"]);
  });

  it("un renglón de otro espacio o de una propuesta ya resuelta no frena", async () => {
    B.agregar("fotofficePropuestaCompra", { id: "otra", workspaceId: "ws-otro", semana: dia("2026-12-28"), urgente: false, estado: "PENDIENTE_SABI", resumen: "", venceEn: LUNES, creadaEn: LUNES });
    B.agregar("fotofficePropuestaCompraRenglon", { propuestaId: "otra", productId: "kodak", cantidad: 640 });
    B.agregar("fotofficePropuestaCompra", { id: "desc", workspaceId: WS, semana: dia("2026-12-21"), urgente: false, estado: "DESCARTADA", resumen: "", venceEn: LUNES, creadaEn: ar("2026-12-22T12:30:00") });
    B.agregar("fotofficePropuestaCompraRenglon", { propuestaId: "desc", productId: "kodak", cantidad: 640 });
    await S.prepararPropuestaCompra(WS, MARTES_1230, deps());
    const p = propuestas().find((x) => x.estado === "PENDIENTE_SABI" && x.workspaceId === WS && x.id !== "otra")!;
    expect(renglonesDe(p.id).map((r) => r.productId)).toEqual(["kodak", "sobres"]);
  });
});

describe("prepararPropuestaCompra: Claude", () => {
  it("usa el porqué y el resumen de Claude, sin tocar las cantidades; los eventos van a Claude", async () => {
    B.agregar("fotofficePedido", { workspaceId: WS, number: 1, eventDate: dia("2027-01-10"), eventLabel: "Colación Sala 5" });
    const bien = redactorFalso((e) => ({
      ok: true,
      textos: { resumen: "Reponer ribbon antes de la colación.", porque: Object.fromEntries(e.renglones.map((r) => [r.productId, `Porqué de ${r.nombre}`])) },
    }));
    await S.prepararPropuestaCompra(WS, MARTES_1230, deps({ redactar: bien.redactar }));
    expect(bien.llamadas[0]!.eventos).toEqual(["10/01: Colación Sala 5"]);
    expect(bien.llamadas[0]!.opciones).toEqual({ urgente: false, sinConteo: true });
    const [p] = propuestas();
    expect(p!.resumen).toBe("Sin conteo esta semana: los números son los del sistema.\nReponer ribbon antes de la colación.");
    expect(renglonesDe(p!.id).map((r) => [r.productId, r.cantidad, r.porque])).toEqual([
      ["kodak", 640, "Porqué de Kit Kodak 305 6R"],
      ["sobres", 100, "Porqué de Sobres 19x24"],
    ]);
  });

  it("con Claude de verdad (cliente falso): si agrega un producto se usa el texto del código y los eventos en el resumen", async () => {
    B.agregar("fotofficePedido", { workspaceId: WS, number: 1, eventDate: dia("2027-01-10"), eventLabel: "Colación Sala 5" });
    const respuesta = "```json\n" + JSON.stringify({ resumen: "Hola", porque: [{ productId: "kodak", texto: "a" }, { productId: "sobres", texto: "b" }, { productId: "otro", texto: "c" }] }) + "\n```";
    const create = vi.fn(async () => ({ content: [{ type: "text", text: respuesta }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } }));
    const cliente = { beta: { messages: { create } } } as unknown as ClienteClaude;
    await S.prepararPropuestaCompra(WS, MARTES_1230, { telegram: { fetch: api.f }, claude: { cliente }, limite: Date.now() + 60_000 });
    // Se le pidió corregir una vez y siguió mal.
    expect(create).toHaveBeenCalledTimes(2);
    const [p] = propuestas();
    expect(p!.resumen).toBe("Sin conteo esta semana: los números son los del sistema.\nCompras de esta semana: 2 renglones\nEventos próximos: 10/01: Colación Sala 5");
    expect(renglonesDe(p!.id)[0]!.porque).toBe("Te alcanza para 9 días y el proveedor tarda 3.");
  });

  it("le pasa lo anotado en la semana y suma al resumen lo que se pidió sin estar cargado", async () => {
    for (const d of ["2026-12-21", "2026-12-28", "2027-01-02"]) {
      B.agregar("fotofficeFaltante", { workspaceId: WS, texto: "portarretratos 20x30 blanco", motivo: "PEDIDO_SIN_STOCK", origen: "MI_DIA", creadoPorUserId: SABI, creadoEn: ar(`${d}T10:00:00`) });
    }
    B.agregar("fotofficeFaltante", { workspaceId: WS, productId: "sobres", motivo: "POCO", origen: "MI_DIA", creadoPorUserId: SABI, creadoEn: ar("2026-12-31T10:00:00") });
    await S.prepararPropuestaCompra(WS, MARTES_1230, deps());
    expect(falla.llamadas[0]!.faltantesSemana).toContain("Sabina anotó «Queda poco»: Sobres 19x24 (jueves 31/12)");
    expect(falla.llamadas[0]!.demanda).toEqual([{ texto: "portarretratos 20x30 blanco", veces: 3 }]);
    expect(propuestas()[0]!.resumen).toContain("Se pidió y no lo tenemos cargado: «portarretratos 20x30 blanco» (3 veces)");
  });
});

describe("itemsParaCompra", () => {
  it("toma demora, proveedor y unidad de la ficha; deja afuera lo quieto sin mínimo", async () => {
    const items = await S.itemsParaCompra(WS, MARTES_1230);
    expect(items.map((i) => i.productId)).toEqual(["kodak", "sobres"]);
    expect(items[0]).toMatchObject({ demoraDias: 3, proveedorId: "fotolag", costoArs: 250000, consumo28: 280, unidadesPorCompra: 640, esSiempre: true, consumoMesAnterior: null, faltanteAbierto: null });
    expect(items[1]).toMatchObject({ minStockQty: 400, consumo28: 0, esSiempre: true });
  });

  it("un faltante abierto es el más fuerte después de la última compra; uno anterior a la compra no cuenta", async () => {
    B.agregar("fotofficePropuestaCompra", { id: "vieja", workspaceId: WS, semana: dia("2026-12-21"), urgente: false, estado: "APROBADA", resumen: "", venceEn: LUNES, creadaEn: ar("2026-12-22T12:30:00") });
    B.agregar("fotofficePropuestaCompraRenglon", { propuestaId: "vieja", productId: "quieto", cantidad: 5, estado: "RECIBIDO", pedidoEn: ar("2026-12-26T10:00:00"), recibidoEn: ar("2026-12-28T10:00:00") });
    B.agregar("fotofficeFaltante", { workspaceId: WS, productId: "quieto", motivo: "AGOTADO", origen: "MI_DIA", creadoEn: ar("2026-12-24T10:00:00") });
    B.agregar("fotofficeFaltante", { workspaceId: WS, productId: "quieto", motivo: "POCO", origen: "MI_DIA", creadoEn: ar("2026-12-30T10:00:00") });
    B.agregar("fotofficeFaltante", { workspaceId: WS, productId: "quieto", motivo: "PEDIDO_SIN_STOCK", origen: "TELEGRAM", creadoEn: ar("2027-01-02T10:00:00") });
    const quieto = (await S.itemsParaCompra(WS, MARTES_1230)).find((i) => i.productId === "quieto");
    expect(quieto?.faltanteAbierto).toBe("PEDIDO_SIN_STOCK");
  });

  it("con una compra anterior, el faltante abierto se cuenta desde la compra aunque pasen más de 30 días", async () => {
    B.agregar("fotofficePropuestaCompra", { id: "vieja", workspaceId: WS, semana: dia("2026-10-26"), urgente: false, estado: "APROBADA", resumen: "", venceEn: LUNES, creadaEn: ar("2026-10-27T12:30:00") });
    B.agregar("fotofficePropuestaCompraRenglon", { propuestaId: "vieja", productId: "quieto", cantidad: 5, estado: "RECIBIDO", pedidoEn: ar("2026-10-28T10:00:00"), recibidoEn: ar("2026-10-30T10:00:00") });
    B.agregar("fotofficeFaltante", { workspaceId: WS, productId: "quieto", motivo: "AGOTADO", origen: "MI_DIA", creadoEn: ar("2026-11-20T10:00:00") });
    const quieto = (await S.itemsParaCompra(WS, MARTES_1230)).find((i) => i.productId === "quieto");
    expect(quieto?.faltanteAbierto).toBe("AGOTADO");
  });

  it("entra a la lista un producto quieto sólo si tiene un faltante abierto; uno anterior a la última compra no alcanza", async () => {
    B.agregar("fotofficePropuestaCompra", { id: "vieja", workspaceId: WS, semana: dia("2026-12-28"), urgente: false, estado: "APROBADA", resumen: "", venceEn: LUNES, creadaEn: ar("2026-12-29T12:30:00") });
    B.agregar("fotofficePropuestaCompraRenglon", { propuestaId: "vieja", productId: "quieto", cantidad: 5, estado: "RECIBIDO", pedidoEn: ar("2026-12-31T10:00:00"), recibidoEn: ar("2027-01-02T10:00:00") });
    // Anotado después de la última propuesta pero antes de la compra: ya está resuelto.
    B.agregar("fotofficeFaltante", { workspaceId: WS, productId: "quieto", motivo: "AGOTADO", origen: "MI_DIA", creadoEn: ar("2026-12-30T10:00:00") });
    expect((await S.itemsParaCompra(WS, MARTES_1230)).map((i) => i.productId)).toEqual(["kodak", "sobres"]);
  });

  it("con un año de historial calcula el mes pasado y el mismo mes del año anterior (meses de Argentina)", async () => {
    movimiento("sobres", -1, "VENTA", ar("2025-12-01T10:00:00"));
    // Enero 2026 (este mes, el año pasado): 60. Diciembre 2026 (el mes pasado): 30, más uno el 1/1 a las 0:30 que ya es enero.
    movimiento("sobres", -60, "VENTA", ar("2026-01-15T10:00:00"));
    movimiento("sobres", -30, "VENTA", ar("2026-12-10T10:00:00"));
    movimiento("sobres", -7, "VENTA", ar("2027-01-01T00:30:00"));
    const sobres = (await S.itemsParaCompra(WS, MARTES_1230)).find((i) => i.productId === "sobres")!;
    expect(sobres).toMatchObject({ consumoMesAnterior: 30, consumoMismoMesAnioPasado: 60 });
  });
});

describe("consumo28PorProducto", () => {
  it("suma ventas, consumo, apartados y lo que faltó en los conteos; no los ajustes deshechos, positivos ni devoluciones", async () => {
    B.agregar("fotofficeConteoStock", { id: "c0", workspaceId: WS, semana: dia("2026-12-28"), estado: "HECHO" });
    B.agregar("fotofficeConteoStockRenglon", { id: "r1", conteoId: "c0", productId: "sobres", sistema: 400, orden: 0 });
    B.agregar("fotofficeConteoStockRenglon", { id: "r2", conteoId: "c0", productId: "quieto", sistema: 400, orden: 1, deshecho: true });
    movimiento("sobres", -20, "AJUSTE", ar("2026-12-28T11:00:00"), { sourceModule: "conteo-stock", sourceRef: "r1" });
    movimiento("quieto", -50, "AJUSTE", ar("2026-12-28T11:00:00"), { sourceModule: "conteo-stock", sourceRef: "r2" });
    movimiento("quieto", 50, "AJUSTE", ar("2026-12-28T12:00:00"), { sourceModule: "conteo-stock-deshacer", sourceRef: "r2" });
    movimiento("sobres", 9, "AJUSTE", ar("2026-12-28T11:00:00"), { sourceModule: "conteo-stock", sourceRef: "r3" });
    movimiento("sobres", -4, "AJUSTE", ar("2026-12-28T11:00:00"), { sourceModule: "manual" });
    movimiento("sobres", -5, "VENTA", ar("2026-12-30T11:00:00"));
    movimiento("sobres", -3, "PEDIDO", ar("2026-12-30T11:00:00"));
    movimiento("sobres", 2, "DEVOLUCION", ar("2026-12-30T11:00:00"));
    movimiento("sobres", -100, "VENTA", ar("2026-12-01T11:00:00"));
    const c = await consumo28PorProducto(WS, MARTES_1230);
    expect(c.get("sobres")).toBe(28);
    expect(c.get("kodak")).toBe(280);
    expect(c.has("quieto")).toBe(false);
  });
});

describe("eventosProximos", () => {
  it("los pedidos con evento en los próximos 30 días, sin los cancelados", async () => {
    B.agregar("fotofficePedido", { workspaceId: WS, number: 1, eventDate: dia("2027-01-10"), eventLabel: "Colación Sala 5" });
    B.agregar("fotofficePedido", { workspaceId: WS, number: 2, eventDate: dia("2027-01-08"), eventLabel: null });
    B.agregar("fotofficePedido", { workspaceId: WS, number: 3, eventDate: dia("2027-01-09"), eventLabel: "XV cancelado", status: "CANCELADO" });
    B.agregar("fotofficePedido", { workspaceId: WS, number: 4, eventDate: dia("2027-03-01"), eventLabel: "Lejos" });
    B.agregar("fotofficePedido", { workspaceId: WS, number: 5, eventDate: dia("2027-01-02"), eventLabel: "Pasado" });
    expect(await S.eventosProximos(WS, MARTES_1230)).toEqual(["08/01: evento", "10/01: Colación Sala 5"]);
  });
});
