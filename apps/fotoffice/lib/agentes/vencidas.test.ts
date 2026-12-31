import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null } }));

const { avisarVencidas } = await import("./vencidas");
const { mensajeRegistrado } = await import("./canal");
const { escribirCanal, CLAVE_CANAL_AGENTES, VARIABLE_TOKEN_AGENTES } = await import("./canal-reglas");

const TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";
const WS = "ws-1";
const ar = (s: string) => new Date(`${s}-03:00`);
// La nota se crea el 25/12 a las 14:00 y con 24 horas de plazo vence el 26/12 a las 14:00.
const AHORA = ar("2026-12-26T18:00:00");
// Con las 48 horas del Vendedor, un hilo que espera desde acá vence el 26/12 a las 10:00.
const HILO_ESPERA = ar("2026-12-24T10:00:00");
const SABI = 40;
const CAMI = 20;

let enviados: { chat_id: string; text: string; reply_markup?: unknown }[] = [];
let falla = false;
const telegram = {
  fetch: (async (_url: unknown, init: RequestInit) => {
    if (falla) return Response.json({ ok: false, error_code: 400, description: "no" }, { status: 400 });
    enviados.push(JSON.parse(String(init.body)));
    return Response.json({ ok: true, result: { message_id: 100 + enviados.length } });
  }) as unknown as typeof fetch,
};
const avisar = (ws = WS, ahora = AHORA) => avisarVencidas(ws, ahora, { telegram });

function sembrar(agentesEncendido = true, miDia = true) {
  B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, encendido: miDia, encendidoDesde: new Date("2026-12-20T00:00:00.000Z"), respaldoUserId: 2, agentesEncendido });
  for (const [userId, name] of [[SABI, "Sabina Gómez"], [CAMI, "Camila Pérez"]] as const) {
    B.agregar("workspaceMembership", { id: `m${userId}`, workspaceId: WS, userId });
    B.agregar("user", { id: userId, name, email: `u${userId}@ejemplo.com` });
  }
  B.agregar("systemSettings", {
    key: CLAVE_CANAL_AGENTES,
    value: escribirCanal({ botId: "1", botUsername: "bot", chatId: "555", chatNombre: null, linkedAt: null, webhookSecretHash: "a".repeat(64), linkCode: null, linkCodeExpiresAt: null }),
  });
}
const responsable = (agente: string, userId: number) => B.agregar("fotofficeAgenteResponsable", { id: `r-${agente}`, workspaceId: WS, agente, userId, plazoHoras: null });
const nota = (id: string, creadaEn = ar("2026-12-25T14:00:00"), titulo = `Nota ${id}`) =>
  B.agregar("fotofficeAgentePropuesta", { id, agente: "PERIODISTA", estado: "PENDIENTE", workspaceId: WS, creadaEn, datos: { nota: { titulo } } });

beforeEach(() => {
  B.vaciar();
  enviados = [];
  falla = false;
  // El registro de cada aviso toma la hora del reloj: se fija para compararla con la de lo propuesto.
  vi.useFakeTimers({ toFake: ["Date"], now: AHORA });
  vi.stubEnv("FOTOFFICE_PERIODISTA_WORKSPACE_ID", WS);
  vi.stubEnv(VARIABLE_TOKEN_AGENTES, TOKEN);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("avisarVencidas", () => {
  it("una nota vencida de Sabi llega una vez a Daniel, con los botones del Periodista", async () => {
    sembrar();
    responsable("PERIODISTA", SABI);
    nota("propuesta1", undefined, "Fotos <nuevas> & más");
    expect(await avisar()).toEqual({ avisadas: 1 });
    expect(enviados).toHaveLength(1);
    expect(enviados[0]).toMatchObject({
      chat_id: "555",
      text: "⏰ Se venció sin aprobar: Fotos &lt;nuevas&gt; &amp; más (de Sabina, vencía el 26/12 a las 14:00).",
    });
    expect(JSON.stringify(enviados[0].reply_markup)).toContain("pe:p:propuesta1");
    // Queda anotado: desde ese chat se entiende a qué nota se refiere (botones y respuestas).
    expect(await mensajeRegistrado("555", "101")).toEqual({ agente: "PERIODISTA", refId: "propuesta1" });

    expect(await avisar()).toEqual({ avisadas: 0 });
    expect(enviados).toHaveLength(1);
  });

  it("los botones son los de cada agente y cada uno se anota con su referencia", async () => {
    sembrar();
    responsable("VENDEDOR", SABI);
    responsable("SALUDOS", CAMI);
    B.agregar("dnxContacto", { id: "c1", nombre: "Foto Club Rosario" });
    B.agregar("dnxVendedorModelo", { id: "modelo01", grupo: "FOTOCLUB", asunto: "Una propuesta", cuerpo: "x", indicaciones: "", landing: "x", creadoEn: ar("2026-12-24T11:00:00") });
    B.agregar("dnxVendedorHilo", { id: "hilo0001", contactoId: "c1", grupo: "FOTOCLUB", token: "t", estado: "ESPERA_DANIEL", propuesta: null, actualizadoEn: HILO_ESPERA });
    B.agregar("client", { id: "cl1", workspaceId: WS, firstName: "Martina", lastName: "Ruiz", businessName: null });
    B.agregar("fotofficeSaludo", { id: "saludo01", workspaceId: WS, proyectoId: "p", clientId: "cl1", anio: 2026, tipo: "XV", texto: "¡Feliz!", fechaEvento: AHORA, venceEn: ar("2026-12-25T23:59:59") });

    expect(await avisar()).toEqual({ avisadas: 3 });
    const botones = enviados.map((e) => JSON.stringify(e.reply_markup)).join(" ");
    expect(botones).toContain("ve:a:modelo01");
    // Sin texto propuesto, sólo «Lo contesto yo».
    expect(botones).toContain("ve:y:hilo0001");
    expect(botones).not.toContain("ve:e:hilo0001");
    expect(botones).toContain("sa:a:saludo01");
    expect(B.datos.fotofficeAgenteMensaje.map((m) => [m.agente, m.refId, m.tipo]).sort()).toEqual([
      ["SALUDOS", "saludo01", "VENCIDA"],
      ["VENDEDOR", "hilo:hilo0001", "VENCIDA"],
      ["VENDEDOR", "modelo:modelo01", "VENCIDA"],
    ]);
  });

  it("un reclamo de cuota vencido lleva los botones de Cobranzas según su paso", async () => {
    sembrar();
    responsable("COBRANZAS", CAMI);
    B.agregar("client", { id: "cl1", workspaceId: WS, firstName: "Ana", lastName: "Pérez", businessName: null, phone: null });
    for (const id of ["pe1", "pe2"]) {
      B.agregar("fotofficePedido", { id, workspaceId: WS, number: `N${id}`, clientId: "cl1", status: "CONFIRMADO", items: [], totals: {}, totalArs: "0", createdAt: ar("2026-10-01T10:00:00") });
      B.agregar("fotofficePedidoCuota", { id: `q-${id}`, workspaceId: WS, pedidoId: id, position: 1, dueDate: new Date("2026-12-10T00:00:00.000Z"), amountArs: "150000.00", suggestedMethod: null });
    }
    const cobranza = (id: string, pedidoId: string, paso: number) =>
      B.agregar("fotofficeCobranza", {
        id, workspaceId: WS, pedidoId, cuotaIds: [`q-${pedidoId}`], montoArs: "150000.00", vencimientoBase: new Date("2026-12-10T00:00:00.000Z"), paso,
        texto: "", estado: "PENDIENTE", venceEn: ar("2026-12-26T10:00:00"), creadaEn: ar("2026-12-24T10:00:00"),
      });
    cobranza("cob00001", "pe1", 1);
    cobranza("cob00003", "pe2", 3);

    expect(await avisar()).toEqual({ avisadas: 2 });
    const porRef = new Map(B.datos.fotofficeAgenteMensaje.map((m, i) => [m.refId, JSON.stringify(enviados[i]!.reply_markup)]));
    expect(porRef.get("cob00001")).toContain("co:a:cob00001");
    // Ana no tiene teléfono: el reclamo es para copiar, no para «Aprobar y enviar».
    expect(porRef.get("cob00001")).toContain("Copiar el mensaje");
    expect(porRef.get("cob00001")).not.toContain("Aprobar y enviar");
    expect(porRef.get("cob00003")).toContain("co:d:cob00003");
    expect(porRef.get("cob00003")).toContain("Ya llamé");
    expect(B.datos.fotofficeAgenteMensaje.every((m) => m.agente === "COBRANZAS" && m.tipo === "VENCIDA")).toBe(true);
  });

  it("lo que no venció no se avisa", async () => {
    sembrar();
    responsable("PERIODISTA", SABI);
    nota("propuesta1", ar("2026-12-26T10:00:00"));
    expect(await avisar()).toEqual({ avisadas: 0 });
    expect(enviados).toEqual([]);
  });

  it("lo de un agente sin responsable no se avisa: ya le llegó a Daniel", async () => {
    sembrar();
    nota("propuesta1");
    expect(await avisar()).toEqual({ avisadas: 0 });
    expect(enviados).toEqual([]);
  });

  it("con el interruptor apagado no hace nada", async () => {
    sembrar(false);
    responsable("PERIODISTA", SABI);
    nota("propuesta1");
    expect(await avisar()).toEqual({ avisadas: 0 });
    expect(enviados).toEqual([]);
  });

  it("con agentes prendido pero «Mi día» apagado tampoco hace nada", async () => {
    sembrar(true, false);
    responsable("PERIODISTA", SABI);
    nota("propuesta1");
    expect(await avisar()).toEqual({ avisadas: 0 });
    expect(enviados).toEqual([]);
  });

  it("fuera del espacio de los agentes no le escribe a nadie", async () => {
    sembrar();
    responsable("SALUDOS", CAMI);
    B.agregar("fotofficeSaludo", { id: "saludo01", workspaceId: WS, proyectoId: "p", clientId: "cl1", anio: 2026, tipo: "XV", texto: "¡Feliz!", fechaEvento: AHORA, venceEn: ar("2026-12-25T23:59:59") });
    vi.stubEnv("FOTOFFICE_PERIODISTA_WORKSPACE_ID", "otro");
    expect(await avisar()).toEqual({ avisadas: 0 });
    expect(enviados).toEqual([]);
  });

  it("si Telegram no lo acepta, no se anota y la corrida siguiente lo reintenta", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    sembrar();
    responsable("PERIODISTA", SABI);
    nota("propuesta1");
    falla = true;
    expect(await avisar()).toEqual({ avisadas: 0 });
    falla = false;
    expect(await avisar()).toEqual({ avisadas: 1 });
    log.mockRestore();
  });

  it("lo que venció hace más de 24 horas ya no se avisa (queda en el «Mi día» del respaldo)", async () => {
    sembrar();
    responsable("PERIODISTA", SABI);
    // Venció hace 30 horas.
    nota("vieja001", ar("2026-12-24T12:00:00"));
    expect(await avisar()).toEqual({ avisadas: 0 });
    expect(enviados).toEqual([]);
  });

  it("manda hasta 5 por corrida, las que vencieron último primero, y el resto en la siguiente", async () => {
    sembrar();
    responsable("PERIODISTA", SABI);
    for (let h = 1; h <= 7; h++) nota(`propuesta${h}`, ar(`2026-12-25T0${h}:00:00`));
    expect(await avisar()).toEqual({ avisadas: 5 });
    expect(B.datos.fotofficeAgenteMensaje.map((m) => m.refId)).toEqual(["propuesta7", "propuesta6", "propuesta5", "propuesta4", "propuesta3"]);
    expect(await avisar()).toEqual({ avisadas: 2 });
    expect(B.datos.fotofficeAgenteMensaje.slice(5).map((m) => m.refId)).toEqual(["propuesta2", "propuesta1"]);
    expect(await avisar()).toEqual({ avisadas: 0 });
  });

  it.each(["2026-12-26T21:00:00", "2026-12-26T23:00:00", "2026-12-27T07:59:00"])("de noche (%s) no sale nada", async (hora) => {
    sembrar();
    responsable("PERIODISTA", SABI);
    nota("propuesta1");
    expect(await avisar(WS, ar(hora))).toEqual({ avisadas: 0 });
    expect(enviados).toEqual([]);
  });

  it.each(["2026-12-27T08:00:00", "2026-12-26T20:59:00"])("en el borde del horario (%s) sale", async (hora) => {
    sembrar();
    responsable("PERIODISTA", SABI);
    nota("propuesta1");
    expect(await avisar(WS, ar(hora))).toEqual({ avisadas: 1 });
    expect(enviados).toHaveLength(1);
  });

  it("lo que venció de noche sale a la mañana", async () => {
    sembrar();
    responsable("PERIODISTA", SABI);
    // Vence el 26/12 a las 22:30.
    nota("propuesta1", ar("2026-12-25T22:30:00"));
    expect(await avisar(WS, ar("2026-12-26T23:00:00"))).toEqual({ avisadas: 0 });
    expect(await avisar(WS, ar("2026-12-27T08:15:00"))).toEqual({ avisadas: 1 });
  });

  it("un hilo que se había avisado y volvió a esperar se avisa de nuevo", async () => {
    sembrar();
    responsable("VENDEDOR", SABI);
    B.agregar("fotofficeAgenteMensaje", { workspaceId: WS, agente: "VENDEDOR", refId: "hilo:hilo0001", chatId: "555", messageId: 1, tipo: "VENCIDA", creadoEn: ar("2026-12-20T10:00:00") });
    B.agregar("dnxContacto", { id: "c1", nombre: "Foto Club Rosario" });
    B.agregar("dnxVendedorHilo", { id: "hilo0001", contactoId: "c1", grupo: "FOTOCLUB", token: "t", estado: "ESPERA_DANIEL", propuesta: { texto: "Hola" }, actualizadoEn: HILO_ESPERA });
    expect(await avisar()).toEqual({ avisadas: 1 });
    expect(await avisar()).toEqual({ avisadas: 0 });
  });
});

describe("avisarVencidas: seguimiento de consultas", () => {
  it("un seguimiento vencido le llega a Daniel con los botones de su dueña, según por dónde sale", async () => {
    sembrar();
    vi.stubEnv("PRESUPUESTO_TOKEN_SECRET", "clave-de-prueba");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.fotoffice.test");
    const creada = ar("2026-12-10T10:00:00");
    B.agregar("client", { id: "c1", workspaceId: WS, firstName: "Laura", lastName: "Gómez", businessName: null, phone: null, email: null });
    B.agregar("serviceSalesLead", { id: "l1", workspaceId: WS, name: "Lead 1", status: "QUOTED", createdAt: creada });
    B.agregar("fotofficeConsulta", { id: "fc1", workspaceId: WS, leadId: "l1", clientId: "c1", categoryId: "cat1", createdAt: creada, vendedoraUserId: SABI });
    B.agregar("fotofficePresupuesto", { id: "p1", workspaceId: WS, consultaLeadId: "l1", clientId: "c1", status: "ENVIADO", currentVersionId: "v1", acceptedVersionId: null, validUntil: null, createdAt: creada });
    B.agregar("fotofficePresupuestoVersion", { id: "v1", workspaceId: WS, presupuestoId: "p1", number: 1, items: [], totals: {}, sentAt: ar("2026-12-15T10:00:00") });
    B.agregar("fotofficeWorkspaceBranding", { workspaceId: WS, publicSlug: "dnx" });
    B.agregar("fotofficeSeguimiento", {
      id: "seg1", workspaceId: WS, consultaLeadId: "l1", presupuestoId: "p1", versionId: "v1", duenaUserId: SABI, paso: 1, texto: "",
      dia: new Date("2026-12-24T00:00:00.000Z"), venceEn: ar("2026-12-26T10:00:00"), creadaEn: ar("2026-12-24T10:00:00"),
    });
    expect(await avisar()).toEqual({ avisadas: 1 });
    expect(enviados[0]!.text).toBe("⏰ Se venció sin aprobar: Seguimiento a Laura Gómez (paso 1) (de Sabina, vencía el 26/12 a las 10:00).");
    expect(enviados[0]!.reply_markup).toEqual({
      inline_keyboard: [[
        { text: "✅ Ya lo mandé yo", callback_data: "sc:a:seg1" },
        { text: "❌ Descartar", callback_data: "sc:d:seg1" },
      ]],
    });
    expect(await mensajeRegistrado("555", "101")).toEqual({ agente: "SEGUIMIENTO", refId: "seg1" });
  });
});

describe("avisarVencidas: propuesta de compra (Stock)", () => {
  function compra(venceEn: Date) {
    B.agregar("product", { id: "sobres", workspaceId: WS, name: "Sobres 19x24", costArs: "150.00", tracksStock: true, isActive: true });
    B.agregar("fotofficePropuestaCompra", {
      id: "pc1", workspaceId: WS, semana: new Date("2026-12-21T00:00:00.000Z"), estado: "PENDIENTE_SABI", urgente: false, resumen: "Faltan sobres.", notaDaniel: null,
      sinConteo: false, venceEn, creadaEn: ar("2026-12-24T10:00:00"),
    });
    B.agregar("fotofficePropuestaCompraRenglon", { id: "r1", propuestaId: "pc1", productId: "sobres", cantidad: 200, porque: "Se terminó." });
  }

  it("la vencida en manos de Sabi pasa a Daniel tal cual y le llega la lista con sus botones, una sola vez", async () => {
    sembrar();
    responsable("STOCK", SABI);
    compra(ar("2026-12-26T10:00:00"));
    expect(await avisar()).toEqual({ avisadas: 1 });
    expect(B.datos.fotofficePropuestaCompra[0]).toMatchObject({ estado: "PENDIENTE_DANIEL" });
    expect(enviados).toHaveLength(1);
    expect(enviados[0]!.chat_id).toBe("555");
    expect(enviados[0]!.text.split("\n")[0]).toBe("Sabi no la revisó a tiempo: te llega tal cual.");
    expect(enviados[0]!.text).toContain("• Sobres 19x24: 200 unidades");
    expect(enviados[0]!.text).toContain("Total estimado: $30.000");
    expect(enviados[0]!.reply_markup).toEqual({
      inline_keyboard: [[
        { text: "✅ Aprobar", callback_data: "st:a:pc1" },
        { text: "❌ Descartar", callback_data: "st:d:pc1" },
      ]],
    });
    expect(await mensajeRegistrado("555", "101")).toEqual({ agente: "STOCK", refId: "compra:pc1" });

    expect(await avisar()).toEqual({ avisadas: 0 });
    expect(enviados).toHaveLength(1);
  });

  it("la que todavía no venció sigue con Sabi", async () => {
    sembrar();
    responsable("STOCK", SABI);
    compra(ar("2026-12-27T10:00:00"));
    expect(await avisar()).toEqual({ avisadas: 0 });
    expect(B.datos.fotofficePropuestaCompra[0]).toMatchObject({ estado: "PENDIENTE_SABI" });
  });
});
