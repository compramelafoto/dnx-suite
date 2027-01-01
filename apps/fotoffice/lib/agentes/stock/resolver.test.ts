import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));

const R = await import("./resolver");
const { TEXTOS_COMPRA, totalEstimado, mensajeCompraParaDaniel, leerBotonCompra, idDeRefCompra } = await import("./mensaje");
const { mensajeRegistrado } = await import("../canal");
const { escribirCanal, CLAVE_CANAL_AGENTES } = await import("../canal-reglas");

const WS = "ws-1";
const SABI = 20;
const CAMI = 21;
const DANIEL = 2;
const TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";
const ar = (s: string) => new Date(`${s}-03:00`);
const dia = (s: string) => new Date(`${s}T00:00:00.000Z`);
const AHORA = ar("2027-01-05T10:00:00");
const HORA = 3_600_000;
const SABI_QUIEN = { userId: SABI, esAdmin: false };
const DANIEL_QUIEN = { userId: DANIEL, esAdmin: true };

function botApi() {
  const llamadas: { metodo: string; cuerpo: Record<string, unknown> }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    llamadas.push({ metodo: String(url).split("/").pop()!, cuerpo: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 70 + llamadas.length } }), { status: 200 });
  }) as typeof fetch;
  return { f, llamadas };
}
let api = botApi();
const deps = () => ({ telegram: { fetch: api.f }, ahora: () => AHORA });
const mensajes = (chat: string) => api.llamadas.filter((l) => l.metodo === "sendMessage" && l.cuerpo.chat_id === chat);

function producto(id: string, name: string, extra: Record<string, unknown> = {}) {
  B.agregar("product", { id, workspaceId: WS, name, stockQty: 0, costArs: null, isActive: true, tracksStock: true, preferredProveedorId: null, kind: "INSUMO", ...extra });
}

function propuesta(estado = "PENDIENTE_SABI", extra: Record<string, unknown> = {}) {
  B.agregar("fotofficePropuestaCompra", {
    id: "pc1", workspaceId: WS, semana: dia("2027-01-04"), estado, urgente: false, resumen: "Faltan sobres.", notaDaniel: null, sinConteo: false,
    venceEn: new Date(AHORA.getTime() + 48 * HORA), creadaEn: ar("2027-01-04T10:00:00"), resueltaEn: null, resueltaPor: null, ...extra,
  });
}

function renglon(id: string, productId: string, cantidad: number, extra: Record<string, unknown> = {}) {
  B.agregar("fotofficePropuestaCompraRenglon", { id, propuestaId: "pc1", productId, cantidad, porque: "Se terminó.", ...extra });
}

const fila = () => B.datos.fotofficePropuestaCompra.find((p) => p.id === "pc1")!;
const renglonDe = (id: string) => B.datos.fotofficePropuestaCompraRenglon.find((r) => r.id === id)!;

beforeEach(() => {
  B.vaciar();
  api = botApi();
  vi.stubEnv("FOTOFFICE_PERIODISTA_WORKSPACE_ID", WS);
  vi.stubEnv("TELEGRAM_AGENTES_BOT_TOKEN", TOKEN);
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://fotoffice.test");
  B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, encendido: true, encendidoDesde: dia("2026-12-20"), respaldoUserId: DANIEL, agentesEncendido: true });
  for (const u of [SABI, CAMI]) {
    B.agregar("workspaceMembership", { id: `m${u}`, workspaceId: WS, userId: u });
    B.agregar("user", { id: u, name: `Persona ${u}`, email: `u${u}@ejemplo.com` });
  }
  B.agregar("fotofficeAgenteResponsable", { workspaceId: WS, agente: "STOCK", userId: SABI, plazoHoras: null });
  B.agregar("fotofficeTelegramPersona", { workspaceId: WS, userId: SABI, chatId: "901" });
  B.agregar("systemSettings", {
    key: CLAVE_CANAL_AGENTES,
    value: escribirCanal({ botId: "1", botUsername: "bot", chatId: "555", chatNombre: null, linkedAt: null, webhookSecretHash: "a".repeat(64), linkCode: null, linkCodeExpiresAt: null }),
  });
  producto("sobres", "Sobres 19x24", { costArs: "150.00" });
  producto("ribbon", "Ribbon <mate>");
  producto("cafe", "Café", { tracksStock: false });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("totalEstimado", () => {
  it("suma costo × cantidad de lo que queda para comprar y cuenta los renglones sin costo", () => {
    expect(
      totalEstimado([
        { cantidad: 200, costoArs: 150, estado: "PROPUESTO" },
        { cantidad: 3, costoArs: null, estado: "PROPUESTO" },
        { cantidad: 10, costoArs: 999, estado: "SACADO" },
      ]),
    ).toEqual({ pesos: 30000, sinCosto: 1 });
  });

  it("sin decimales perdidos", () => {
    expect(totalEstimado([{ cantidad: 3, costoArs: 0.1 }])).toEqual({ pesos: 0.3, sinCosto: 0 });
  });
});

describe("mensaje y botones", () => {
  it("el mensaje a Daniel lista cada renglón, el total y cómo corregir (HTML escapado)", () => {
    const t = mensajeCompraParaDaniel({ urgente: false, renglones: [{ nombre: "Ribbon <mate>", cantidad: 1, costoArs: null }, { nombre: "Sobres", cantidad: 200, costoArs: 150 }] });
    expect(t).toContain("• Ribbon &lt;mate&gt;: 1 unidad");
    expect(t).toContain("• Sobres: 200 unidades");
    expect(t).toContain("Total estimado: $30.000 (1 sin costo cargado)");
    expect(t).toContain("Para corregir, respondé este mensaje con lo que hay que cambiar.");
    expect(mensajeCompraParaDaniel({ urgente: true, renglones: [], vencida: true }).split("\n")[0]).toBe("Sabi no la revisó a tiempo: te llega tal cual.");
  });

  it("lee los botones st:a y st:d y la referencia compra:<id>", () => {
    expect(leerBotonCompra("st:a:pc1")).toEqual({ accion: "APROBAR", id: "pc1" });
    expect(leerBotonCompra("st:d:pc1")).toEqual({ accion: "DESCARTAR", id: "pc1" });
    expect(leerBotonCompra("st:fm:f1:P")).toBeNull();
    expect(leerBotonCompra("st:a:")).toBeNull();
    expect(idDeRefCompra("compra:pc1")).toBe("pc1");
    expect(idDeRefCompra("pc1")).toBeNull();
  });
});

describe("revisión de Sabi", () => {
  it("cambia la cantidad, saca y vuelve a poner un renglón", async () => {
    propuesta();
    renglon("r1", "sobres", 200);
    expect(await R.editarRenglon(WS, "r1", { cantidad: 300 }, SABI_QUIEN)).toMatchObject({ ok: true });
    expect(renglonDe("r1").cantidad).toBe(300);
    expect(await R.editarRenglon(WS, "r1", { sacar: true }, SABI_QUIEN)).toMatchObject({ ok: true });
    expect(renglonDe("r1").estado).toBe("SACADO");
    expect(await R.editarRenglon(WS, "r1", { sacar: false }, SABI_QUIEN)).toMatchObject({ ok: true });
    expect(renglonDe("r1").estado).toBe("PROPUESTO");
  });

  it("rechaza cantidades que no son enteros de 1 para arriba", async () => {
    propuesta();
    renglon("r1", "sobres", 200);
    for (const cantidad of [0, -1, 1.5, Number.NaN]) {
      expect(await R.editarRenglon(WS, "r1", { cantidad }, SABI_QUIEN)).toEqual({ ok: false, texto: TEXTOS_COMPRA.cantidadInvalida });
      expect(await R.agregarRenglon(WS, "pc1", "ribbon", cantidad, SABI_QUIEN)).toEqual({ ok: false, texto: TEXTOS_COMPRA.cantidadInvalida });
    }
    expect(renglonDe("r1").cantidad).toBe(200);
  });

  it("no deja tocar a otra persona del equipo ni otra propuesta del espacio, ni con la propuesta en manos de Daniel", async () => {
    propuesta();
    renglon("r1", "sobres", 200);
    expect(await R.editarRenglon(WS, "r1", { cantidad: 5 }, { userId: CAMI, esAdmin: false })).toEqual({ ok: false, texto: TEXTOS_COMPRA.noEsTuya });
    expect(await R.editarRenglon("otro-ws", "r1", { cantidad: 5 }, DANIEL_QUIEN)).toEqual({ ok: false, texto: TEXTOS_COMPRA.noExiste });
    fila().estado = "PENDIENTE_DANIEL";
    expect(await R.editarRenglon(WS, "r1", { cantidad: 5 }, SABI_QUIEN)).toEqual({ ok: false, texto: TEXTOS_COMPRA.noSePuedeCambiar });
    expect(await R.agregarRenglon(WS, "pc1", "ribbon", 2, DANIEL_QUIEN)).toEqual({ ok: false, texto: TEXTOS_COMPRA.noSePuedeCambiar });
    expect(renglonDe("r1").cantidad).toBe(200);
  });

  it("Daniel también puede revisarla", async () => {
    propuesta();
    renglon("r1", "sobres", 200);
    expect(await R.editarRenglon(WS, "r1", { cantidad: 7 }, DANIEL_QUIEN)).toMatchObject({ ok: true });
  });

  it("agrega un producto como «Lo agregó Sabi»; si ya estaba (aunque sacado) lo actualiza", async () => {
    propuesta();
    renglon("r1", "sobres", 200, { estado: "SACADO" });
    expect(await R.agregarRenglon(WS, "pc1", "ribbon", 2, SABI_QUIEN)).toMatchObject({ ok: true });
    const nuevo = B.datos.fotofficePropuestaCompraRenglon.find((r) => r.productId === "ribbon")!;
    expect(nuevo).toMatchObject({ propuestaId: "pc1", cantidad: 2, origen: "SABI", porque: "Lo agregó Sabi", estado: "PROPUESTO" });

    expect(await R.agregarRenglon(WS, "pc1", "sobres", 50, SABI_QUIEN)).toMatchObject({ ok: true });
    expect(renglonDe("r1")).toMatchObject({ cantidad: 50, estado: "PROPUESTO" });
    expect(B.datos.fotofficePropuestaCompraRenglon.filter((r) => r.productId === "sobres")).toHaveLength(1);
  });

  it("no agrega un producto sin control de stock ni de otro espacio", async () => {
    propuesta();
    B.agregar("product", { id: "ajeno", workspaceId: "otro", name: "Ajeno", tracksStock: true, isActive: true });
    expect(await R.agregarRenglon(WS, "pc1", "cafe", 1, SABI_QUIEN)).toEqual({ ok: false, texto: TEXTOS_COMPRA.productoInvalido });
    expect(await R.agregarRenglon(WS, "pc1", "ajeno", 1, SABI_QUIEN)).toEqual({ ok: false, texto: TEXTOS_COMPRA.productoInvalido });
    expect(B.datos.fotofficePropuestaCompraRenglon).toHaveLength(0);
  });
});

describe("candado de la propuesta", () => {
  /** Simula que otra transacción la cambió y confirmó justo antes de que esta tome el candado. */
  function alBloquear(cambiar: () => void) {
    B.ganchos.alEjecutarSql = (texto) => {
      if (texto.includes("FOR UPDATE") && texto.includes('"FotofficePropuestaCompra"')) cambiar();
    };
  }
  afterEach(() => {
    B.ganchos.alEjecutarSql = null;
  });

  it("editar, agregar y mandar bloquean la propuesta (id y espacio) antes de escribir", async () => {
    propuesta();
    renglon("r1", "sobres", 200);
    B.sql.length = 0;
    await R.editarRenglon(WS, "r1", { cantidad: 5 }, SABI_QUIEN);
    await R.agregarRenglon(WS, "pc1", "ribbon", 2, SABI_QUIEN);
    await R.mandarADaniel(WS, "pc1", SABI_QUIEN, deps());
    const candados = B.sql.filter((q) => q.texto.includes("FOR UPDATE") && q.texto.includes('"FotofficePropuestaCompra"'));
    expect(candados.map((q) => q.valores)).toEqual([["pc1", WS], ["pc1", WS], ["pc1", WS]]);
  });

  it("si la mandaron a Daniel mientras tanto, el cambio de Sabi no se aplica", async () => {
    propuesta();
    renglon("r1", "sobres", 200);
    alBloquear(() => (fila().estado = "PENDIENTE_DANIEL"));
    expect(await R.editarRenglon(WS, "r1", { cantidad: 5 }, SABI_QUIEN)).toEqual({ ok: false, texto: TEXTOS_COMPRA.noSePuedeCambiar });
    expect(await R.agregarRenglon(WS, "pc1", "ribbon", 2, SABI_QUIEN)).toEqual({ ok: false, texto: TEXTOS_COMPRA.noSePuedeCambiar });
    expect(renglonDe("r1").cantidad).toBe(200);
    expect(B.datos.fotofficePropuestaCompraRenglon).toHaveLength(1);
  });

  it("si la descartaron mientras tanto, no se manda a Daniel", async () => {
    propuesta();
    renglon("r1", "sobres", 200);
    alBloquear(() => (fila().estado = "DESCARTADA"));
    expect(await R.mandarADaniel(WS, "pc1", SABI_QUIEN, deps())).toEqual({ ok: false, texto: TEXTOS_COMPRA.noSePuedeCambiar });
    expect(fila().estado).toBe("DESCARTADA");
    expect(api.llamadas).toHaveLength(0);
  });
});

describe("mandarADaniel", () => {
  it("pasa a PENDIENTE_DANIEL y le llega a Daniel con la lista, el total y los botones, anotado como compra:<id>", async () => {
    propuesta();
    renglon("r1", "sobres", 200);
    renglon("r2", "ribbon", 1);
    renglon("r3", "cafe", 9, { estado: "SACADO" });
    expect(await R.mandarADaniel(WS, "pc1", SABI_QUIEN, deps())).toEqual({ ok: true, texto: TEXTOS_COMPRA.mandada });
    expect(fila()).toMatchObject({ estado: "PENDIENTE_DANIEL", venceEn: new Date(AHORA.getTime() + 48 * HORA) });

    const [m] = mensajes("555");
    expect(m).toBeDefined();
    const texto = String(m!.cuerpo.text);
    expect(texto).toContain("• Ribbon &lt;mate&gt;: 1 unidad");
    expect(texto).toContain("• Sobres 19x24: 200 unidades");
    expect(texto).not.toContain("Café");
    expect(texto).toContain("Total estimado: $30.000 (1 sin costo cargado)");
    expect(JSON.stringify(m!.cuerpo.reply_markup)).toContain("st:a:pc1");
    expect(JSON.stringify(m!.cuerpo.reply_markup)).toContain("st:d:pc1");
    expect(await mensajeRegistrado("555", "71")).toEqual({ agente: "STOCK", refId: "compra:pc1" });
  });

  it("sin renglones para comprar no se manda", async () => {
    propuesta();
    renglon("r1", "sobres", 200, { estado: "SACADO" });
    expect(await R.mandarADaniel(WS, "pc1", SABI_QUIEN, deps())).toEqual({ ok: false, texto: TEXTOS_COMPRA.sinRenglones });
    expect(fila().estado).toBe("PENDIENTE_SABI");
    expect(api.llamadas).toHaveLength(0);
  });

  it("otra persona del equipo no la puede mandar; dos veces, la segunda no hace nada", async () => {
    propuesta();
    renglon("r1", "sobres", 200);
    expect(await R.mandarADaniel(WS, "pc1", { userId: CAMI, esAdmin: false }, deps())).toEqual({ ok: false, texto: TEXTOS_COMPRA.noEsTuya });
    expect(await R.mandarADaniel(WS, "pc1", SABI_QUIEN, deps())).toMatchObject({ ok: true });
    expect(await R.mandarADaniel(WS, "pc1", SABI_QUIEN, deps())).toMatchObject({ ok: false });
    expect(mensajes("555")).toHaveLength(1);
  });

  it("si Telegram falla, igual queda en manos de Daniel", async () => {
    propuesta();
    renglon("r1", "sobres", 200);
    const r = await R.mandarADaniel(WS, "pc1", SABI_QUIEN, { ahora: () => AHORA, telegram: { fetch: (async () => { throw new Error("sin red"); }) as unknown as typeof fetch } });
    expect(r).toMatchObject({ ok: true });
    expect(fila().estado).toBe("PENDIENTE_DANIEL");
  });
});

describe("resolverCompra", () => {
  it("aprobar desde PENDIENTE_SABI es rechazado", async () => {
    propuesta("PENDIENTE_SABI");
    expect(await R.resolverCompra("pc1", "APROBAR", { userId: null }, deps())).toEqual({ ok: false, texto: TEXTOS_COMPRA.soloDesdeDaniel });
    expect(fila().estado).toBe("PENDIENTE_SABI");
    expect(api.llamadas).toHaveLength(0);
  });

  it("aprobar le avisa a Sabi y le saca los botones al mensaje de Daniel", async () => {
    propuesta("PENDIENTE_DANIEL");
    B.agregar("fotofficeAgenteMensaje", { workspaceId: WS, agente: "STOCK", refId: "compra:pc1", chatId: "555", messageId: 60, tipo: "PROPUESTA" });
    expect(await R.resolverCompra("pc1", "APROBAR", { userId: DANIEL }, deps())).toEqual({ ok: true, texto: TEXTOS_COMPRA.aprobada });
    expect(fila()).toMatchObject({ estado: "APROBADA", resueltaPor: DANIEL, resueltaEn: AHORA });
    const [aviso] = mensajes("901");
    expect(aviso!.cuerpo.text).toBe("Daniel aprobó la compra: hacé el pedido");
    expect(JSON.stringify(aviso!.cuerpo.reply_markup)).toContain("https://fotoffice.test/mi-dia");
    expect(api.llamadas.some((l) => l.metodo === "editMessageReplyMarkup" && l.cuerpo.message_id === 60)).toBe(true);
  });

  it("aprobar dos veces resuelve una sola", async () => {
    propuesta("PENDIENTE_DANIEL");
    const [a, b] = await Promise.all([R.resolverCompra("pc1", "APROBAR", { userId: null }, deps()), R.resolverCompra("pc1", "APROBAR", { userId: null }, deps())]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect([a, b].find((r) => !r.ok)!.texto).toBe("Esta compra ya se resolvió.");
    expect(mensajes("901")).toHaveLength(1);
  });

  it("corregir deja PENDIENTE_SABI con la nota y un plazo nuevo, y le avisa a Sabi", async () => {
    propuesta("PENDIENTE_DANIEL", { venceEn: ar("2027-01-01T10:00:00") });
    renglon("r1", "sobres", 200);
    expect(await R.resolverCompra("pc1", "CORREGIR", { userId: null, nota: "  Pedí 100 sobres, no 200  " }, deps())).toEqual({ ok: true, texto: TEXTOS_COMPRA.corregida });
    expect(fila()).toMatchObject({ estado: "PENDIENTE_SABI", notaDaniel: "Pedí 100 sobres, no 200", venceEn: new Date(AHORA.getTime() + 48 * HORA), resueltaEn: null });
    expect(renglonDe("r1")).toMatchObject({ cantidad: 200, estado: "PROPUESTO" });
    const [aviso] = mensajes("901");
    expect(aviso!.cuerpo.text).toBe("Daniel pidió cambios en la compra: Pedí 100 sobres, no 200");
    expect(JSON.stringify(aviso!.cuerpo.reply_markup)).toContain("Ver en Mi día");
  });

  it("corregir sin nota o desde PENDIENTE_SABI no hace nada", async () => {
    propuesta("PENDIENTE_DANIEL");
    expect(await R.resolverCompra("pc1", "CORREGIR", { userId: null, nota: "   " }, deps())).toEqual({ ok: false, texto: TEXTOS_COMPRA.faltaNota });
    fila().estado = "PENDIENTE_SABI";
    expect(await R.resolverCompra("pc1", "CORREGIR", { userId: null, nota: "algo" }, deps())).toEqual({ ok: false, texto: TEXTOS_COMPRA.soloDesdeDaniel });
    expect(fila().notaDaniel).toBeNull();
  });

  it("descartar desde cualquier estado pendiente, sin tocar los renglones; después ya está resuelta", async () => {
    propuesta("PENDIENTE_SABI");
    renglon("r1", "sobres", 200);
    expect(await R.resolverCompra("pc1", "DESCARTAR", { userId: SABI }, deps())).toEqual({ ok: true, texto: TEXTOS_COMPRA.descartada });
    expect(fila()).toMatchObject({ estado: "DESCARTADA", resueltaPor: SABI });
    expect(renglonDe("r1").estado).toBe("PROPUESTO");
    expect(await R.resolverCompra("pc1", "DESCARTAR", { userId: SABI }, deps())).toEqual({ ok: false, texto: "Esta compra ya se resolvió." });
    expect(await R.resolverCompra("pc1", "APROBAR", { userId: null }, deps())).toEqual({ ok: false, texto: "Esta compra ya se resolvió." });
  });

  it("con espacio, no resuelve una propuesta de otro espacio", async () => {
    propuesta("PENDIENTE_DANIEL");
    expect(await R.resolverCompra("pc1", "APROBAR", { userId: null, workspaceId: "otro" }, deps())).toEqual({ ok: false, texto: TEXTOS_COMPRA.noExiste });
    expect(fila().estado).toBe("PENDIENTE_DANIEL");
  });
});

describe("pasarVencidaADaniel", () => {
  it("lo vencido en PENDIENTE_SABI pasa a Daniel tal cual, con la primera línea de vencida", async () => {
    propuesta("PENDIENTE_SABI", { venceEn: new Date(AHORA.getTime() - HORA) });
    renglon("r1", "sobres", 200);
    expect(await R.pasarVencidaADaniel(WS, "pc1", AHORA, deps())).toEqual({ pasada: true, avisada: true });
    expect(fila().estado).toBe("PENDIENTE_DANIEL");
    const texto = String(mensajes("555")[0]!.cuerpo.text);
    expect(texto.startsWith("Sabi no la revisó a tiempo: te llega tal cual.")).toBe(true);
    expect(await R.pasarVencidaADaniel(WS, "pc1", AHORA, deps())).toEqual({ pasada: false, avisada: false });
  });

  it("lo que todavía no venció no se toca", async () => {
    propuesta("PENDIENTE_SABI");
    expect(await R.pasarVencidaADaniel(WS, "pc1", AHORA, deps())).toEqual({ pasada: false, avisada: false });
    expect(fila().estado).toBe("PENDIENTE_SABI");
  });
});

describe("cantidad con la unidad de compra", () => {
  it("primero las unidades de stock y, si se compra por kit, cuántos kits", async () => {
    const { cantidadConUnidad } = await import("./mensaje");
    expect(cantidadConUnidad(640, { unidadesPorCompra: 640, unidadCompra: "kit" })).toBe("640 unidades (1 kit)");
    expect(cantidadConUnidad(960, { unidadesPorCompra: 640, unidadCompra: "kit" })).toBe("960 unidades (1,5 kits)");
    expect(cantidadConUnidad(100, { unidadesPorCompra: 3, unidadCompra: "paquete" })).toBe("100 unidades (33,3 paquetes)");
    expect(cantidadConUnidad(1280, { unidadesPorCompra: 640, unidadCompra: "kit" })).toBe("1280 unidades (2 kits)");
    expect(cantidadConUnidad(10, { unidadesPorCompra: 640, unidadCompra: "kit" })).toBe("10 unidades");
    expect(cantidadConUnidad(20, { unidadesPorCompra: 10, unidadCompra: "pack" })).toBe("20 unidades (2 packs)");
    expect(cantidadConUnidad(1)).toBe("1 unidad");
    expect(cantidadConUnidad(5, { unidadesPorCompra: 1, unidadCompra: "rollo" })).toBe("5 unidades");
    expect(cantidadConUnidad(5, { unidadesPorCompra: 10, unidadCompra: null })).toBe("5 unidades");
  });

  it("el Telegram a Daniel lleva los kits del insumo", async () => {
    producto("kodak", "Kit Kodak 305");
    B.agregar("fotofficeInsumo", { workspaceId: WS, productId: "kodak", unidadCompra: "kit", unidadesPorCompra: 640 });
    propuesta();
    renglon("r1", "kodak", 640);
    await R.mandarADaniel(WS, "pc1", SABI_QUIEN, deps());
    expect(String(mensajes("555")[0]!.cuerpo.text)).toContain("• Kit Kodak 305: 640 unidades (1 kit)");
  });
});

describe("plural de la unidad de compra", () => {
  it("kit, paquete y caja; si no, «s» tras vocal y «es» tras consonante; sólo la primera palabra", async () => {
    const { pluralUnidadCompra } = await import("./mensaje");
    expect(["kit", "paquete", "caja", "rollo", "pack", "Kit", "paquete de 100"].map(pluralUnidadCompra)).toEqual([
      "kits", "paquetes", "cajas", "rollos", "packs", "Kits", "paquetes de 100",
    ]);
  });
});

describe("descarte de Sabi", () => {
  it("si la descarta la responsable de Stock, a Daniel le llega con la lista", async () => {
    propuesta("PENDIENTE_SABI");
    renglon("r1", "sobres", 200);
    expect((await R.resolverCompra("pc1", "DESCARTAR", { userId: SABI, workspaceId: WS, esAdmin: false }, deps())).ok).toBe(true);
    const texto = String(mensajes("555")[0]!.cuerpo.text);
    expect(texto.split("\n")[0]).toBe(TEXTOS_COMPRA.descartadaPorSabi);
    expect(texto).toContain("• Sobres 19x24: 200 unidades");
  });

  it("si la descarta Daniel (administrador o su chat), no se le avisa a él mismo", async () => {
    propuesta("PENDIENTE_DANIEL");
    await R.resolverCompra("pc1", "DESCARTAR", { userId: DANIEL, workspaceId: WS, esAdmin: true }, deps());
    expect(mensajes("555")).toHaveLength(0);
  });

  it("desde su chat de agentes (sin usuario) tampoco", async () => {
    propuesta("PENDIENTE_DANIEL");
    await R.resolverCompra("pc1", "DESCARTAR", { userId: null, workspaceId: WS }, deps());
    expect(mensajes("555")).toHaveLength(0);
  });

  it("si Telegram falla, igual queda descartada", async () => {
    propuesta("PENDIENTE_SABI");
    renglon("r1", "sobres", 200);
    const caido = (async () => new Response("{}", { status: 500 })) as unknown as typeof fetch;
    expect((await R.resolverCompra("pc1", "DESCARTAR", { userId: SABI, workspaceId: WS }, { telegram: { fetch: caido }, ahora: () => AHORA })).ok).toBe(true);
    expect(fila().estado).toBe("DESCARTADA");
  });
});

describe("seguirComprasDeDaniel", () => {
  const vencida = { venceEn: new Date(AHORA.getTime() - HORA) };

  it("la primera vez que vence en manos de Daniel le llega un solo recordatorio, con la lista y los botones, y 5 días más", async () => {
    propuesta("PENDIENTE_DANIEL", vencida);
    renglon("r1", "sobres", 200);
    expect(await R.seguirComprasDeDaniel(WS, AHORA, deps())).toEqual({ recordadas: 1, vencidas: 0 });
    expect(fila()).toMatchObject({ estado: "PENDIENTE_DANIEL", recordadaDanielEn: AHORA, venceEn: new Date(AHORA.getTime() + 5 * 24 * HORA) });
    const [m] = mensajes("555");
    const texto = String(m!.cuerpo.text);
    expect(texto.split("\n")[0]).toBe("La compra sigue esperando tu respuesta.");
    expect(texto).toContain("• Sobres 19x24: 200 unidades");
    expect(JSON.stringify(m!.cuerpo.reply_markup)).toContain("st:a:pc1");
    expect(await mensajeRegistrado("555", String(70 + api.llamadas.length))).toEqual({ agente: "STOCK", refId: "compra:pc1" });

    // Otra corrida antes de los 5 días no hace nada.
    expect(await R.seguirComprasDeDaniel(WS, new Date(AHORA.getTime() + HORA), deps())).toEqual({ recordadas: 0, vencidas: 0 });
    expect(mensajes("555")).toHaveLength(1);
  });

  it("si vuelve a vencer después del recordatorio, queda VENCIDA sin tocar los renglones y sin botones", async () => {
    propuesta("PENDIENTE_DANIEL", { ...vencida, recordadaDanielEn: new Date(AHORA.getTime() - 6 * 24 * HORA) });
    renglon("r1", "sobres", 200);
    B.agregar("fotofficeAgenteMensaje", { id: "am1", workspaceId: WS, agente: "STOCK", refId: "compra:pc1", chatId: "555", messageId: 60, tipo: "PROPUESTA" });
    expect(await R.seguirComprasDeDaniel(WS, AHORA, deps())).toEqual({ recordadas: 0, vencidas: 1 });
    expect(fila()).toMatchObject({ estado: "VENCIDA", resueltaEn: AHORA });
    expect(renglonDe("r1").estado).toBe("PROPUESTO");
    expect(mensajes("555")).toHaveLength(0);
    expect(api.llamadas.some((l) => l.metodo === "editMessageReplyMarkup")).toBe(true);
    // Cerrada: ya no se puede aprobar.
    expect(await R.resolverCompra("pc1", "APROBAR", { userId: null }, deps())).toEqual({ ok: false, texto: TEXTOS_COMPRA.yaResuelta });
    expect(await R.seguirComprasDeDaniel(WS, AHORA, deps())).toEqual({ recordadas: 0, vencidas: 0 });
  });

  it("no toca lo que no venció, lo que tiene Sabi, ni corre de noche", async () => {
    propuesta("PENDIENTE_DANIEL");
    expect(await R.seguirComprasDeDaniel(WS, AHORA, deps())).toEqual({ recordadas: 0, vencidas: 0 });
    B.datos.fotofficePropuestaCompra[0]!.estado = "PENDIENTE_SABI";
    B.datos.fotofficePropuestaCompra[0]!.venceEn = vencida.venceEn;
    expect(await R.seguirComprasDeDaniel(WS, AHORA, deps())).toEqual({ recordadas: 0, vencidas: 0 });
    B.datos.fotofficePropuestaCompra[0]!.estado = "PENDIENTE_DANIEL";
    expect(await R.seguirComprasDeDaniel(WS, ar("2027-01-05T23:30:00"), deps())).toEqual({ recordadas: 0, vencidas: 0 });
    expect(fila().recordadaDanielEn).toBeNull();
    expect(mensajes("555")).toHaveLength(0);
  });

  it("si Telegram falla, igual queda marcado (no se repite) y el plazo corre", async () => {
    propuesta("PENDIENTE_DANIEL", vencida);
    renglon("r1", "sobres", 200);
    const caido = (async () => new Response("{}", { status: 500 })) as unknown as typeof fetch;
    expect(await R.seguirComprasDeDaniel(WS, AHORA, { telegram: { fetch: caido } })).toEqual({ recordadas: 1, vencidas: 0 });
    expect(fila().recordadaDanielEn).toEqual(AHORA);
  });

  it("mandarla otra vez a Daniel (después de corregir) vuelve a dar un recordatorio", async () => {
    propuesta("PENDIENTE_SABI", { recordadaDanielEn: new Date(AHORA.getTime() - 24 * HORA) });
    renglon("r1", "sobres", 200);
    await R.mandarADaniel(WS, "pc1", SABI_QUIEN, deps());
    expect(fila()).toMatchObject({ estado: "PENDIENTE_DANIEL", recordadaDanielEn: null });
  });
});
