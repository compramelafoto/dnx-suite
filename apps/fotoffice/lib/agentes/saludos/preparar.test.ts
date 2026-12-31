import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
// Trae el SDK de Claude, que no está instalado acá: las pruebas pasan un cliente falso.
vi.mock("@repo/dnx-bot", () => ({ Anthropic: class {} }));

const { prepararSaludos, SALUDOS_POR_CORRIDA } = await import("./preparar");
import type { ClienteClaude } from "../claude";
import type { Redactar } from "./redactor";

const WS = "ws-1";
const CAMI = 20;
const TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";
/** Un instante en hora argentina. */
const ar = (s: string) => new Date(`${s}-03:00`);
/** Una columna `@db.Date`: medianoche UTC de ese día. */
const dia = (s: string) => new Date(`${s}T00:00:00.000Z`);
const AHORA = ar("2026-12-24T10:00:00");

function botApi() {
  const llamadas: { metodo: string; cuerpo: Record<string, unknown> }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    llamadas.push({ metodo: String(url).split("/").pop()!, cuerpo: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 71 } }), { status: 200 });
  }) as typeof fetch;
  return { f, llamadas };
}

let api = botApi();
let redactar = vi.fn<Redactar>(async () => ({ ok: true, texto: "¡Feliz cumple, Orne! Te abrazamos desde DNX Estudio." }));
const deps = () => ({ redactar, telegram: { fetch: api.f } });

/** Un trabajo con su recorrido (por omisión, abierto). */
function trabajo(
  id: string,
  d: { name: string; clientId?: string; eventDate: string; circuitId?: string; recorrido?: Record<string, unknown>; proyecto?: Record<string, unknown> },
) {
  const circuitId = d.circuitId ?? "cE";
  B.agregar("fotofficeProyecto", {
    id, workspaceId: WS, number: id, name: d.name, clientId: d.clientId ?? "cl1", circuitId,
    eventDate: dia(d.eventDate), baseDate: dia(d.eventDate), ...d.proyecto,
  });
  B.agregar("fotofficeJourney", { id: `j-${id}`, workspaceId: WS, circuitId, kind: "TRABAJO", subjectType: "PROYECTO", subjectId: id, ...d.recorrido });
}

beforeEach(() => {
  B.vaciar();
  api = botApi();
  redactar = vi.fn<Redactar>(async () => ({ ok: true, texto: "¡Feliz cumple, Orne! Te abrazamos desde DNX Estudio." }));
  vi.stubEnv("FOTOFFICE_PERIODISTA_WORKSPACE_ID", WS);
  vi.stubEnv("TELEGRAM_AGENTES_BOT_TOKEN", TOKEN);
  B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, encendido: true, encendidoDesde: dia("2026-12-20"), respaldoUserId: 2, agentesEncendido: true });
  B.agregar("workspaceMembership", { id: "m20", workspaceId: WS, userId: CAMI });
  B.agregar("fotofficeAgenteResponsable", { workspaceId: WS, agente: "SALUDOS", userId: CAMI, plazoHoras: null });
  B.agregar("fotofficeTelegramPersona", { workspaceId: WS, userId: CAMI, chatId: "901" });
  B.agregar("fotofficeCircuit", { id: "cE", workspaceId: WS, name: "Eventos sociales", kind: "TRABAJO" });
  B.agregar("fotofficeCircuit", { id: "cM", workspaceId: WS, name: "Mostrador", kind: "TRABAJO" });
  B.agregar("client", { id: "cl1", workspaceId: WS, firstName: "Orne", lastName: "Paz", businessName: null, phone: "341 555-1234" });
  B.agregar("workspace", { id: WS, name: "Espacio DNX" });
});
afterEach(() => vi.unstubAllEnvs());

const saludos = () => B.datos.fotofficeSaludo;

describe("prepararSaludos", () => {
  it("un XV del 25/12/2020, el 24/12/2026: prepara el saludo de 21 años, vence al terminar el 25 y se lo manda a Cami", async () => {
    trabajo("prF", { name: "XV de Orne · Foto", eventDate: "2020-12-25" });
    expect(await prepararSaludos(WS, AHORA, deps())).toEqual({ preparados: 1, fallidos: 0 });

    expect(saludos()).toHaveLength(1);
    const s = saludos()[0]!;
    expect(s).toMatchObject({
      workspaceId: WS, proyectoId: "prF", clientId: "cl1", fechaEvento: dia("2020-12-25"), anio: 2026, tipo: "XV",
      texto: "¡Feliz cumple, Orne! Te abrazamos desde DNX Estudio.", estado: "PENDIENTE",
    });
    expect((s.venceEn as Date).toISOString()).toBe("2026-12-26T02:59:59.999Z");
    expect(redactar.mock.calls[0]![0]).toMatchObject({ datos: { tipo: "XV", numero: 21, nombre: "Orne Paz", trabajo: "XV de Orne · Foto", fecha: "2026-12-25" } });

    expect(api.llamadas.map((l) => l.metodo)).toEqual(["sendMessage"]);
    const envio = api.llamadas[0]!.cuerpo;
    expect(envio.chat_id).toBe("901");
    expect(String(envio.text)).toContain("¡Feliz cumple, Orne!");
    expect(String(envio.text)).toContain("Para corregir, respondé a este mensaje");
    expect(envio.reply_markup).toEqual({
      inline_keyboard: [[{ text: "✅ Aprobar", callback_data: `sa:a:${s.id}` }, { text: "❌ Descartar", callback_data: `sa:d:${s.id}` }]],
    });
    expect(B.datos.fotofficeAgenteMensaje).toEqual([
      expect.objectContaining({ workspaceId: WS, agente: "SALUDOS", refId: s.id, chatId: "901", messageId: 71, tipo: "PROPUESTA" }),
    ]);
  });

  it("un trabajo de foto y otro de video del mismo cliente y fecha preparan uno solo", async () => {
    trabajo("prF", { name: "Boda Sofía y Franco · Foto", eventDate: "2018-12-25" });
    trabajo("prV", { name: "Boda Sofía y Franco · Video", eventDate: "2018-12-25" });
    expect(await prepararSaludos(WS, AHORA, deps())).toEqual({ preparados: 1, fallidos: 0 });
    expect(saludos()).toHaveLength(1);
    expect(saludos()[0]).toMatchObject({ tipo: "BODA", anio: 2026 });
    expect(redactar.mock.calls[0]![0].datos.numero).toBe(8);
  });

  it("correr dos veces no duplica", async () => {
    trabajo("prF", { name: "XV de Orne", eventDate: "2020-12-25" });
    await prepararSaludos(WS, AHORA, deps());
    expect(await prepararSaludos(WS, ar("2026-12-24T10:15:00"), deps())).toEqual({ preparados: 0, fallidos: 0 });
    expect(saludos()).toHaveLength(1);
    expect(redactar).toHaveBeenCalledOnce();
  });

  it("también el día mismo (hoy) y aunque el trabajo esté en un circuito con «Evento» en mayúscula", async () => {
    B.datos.fotofficeCircuit[0]!.name = "EVENTOS";
    trabajo("prF", { name: "XV de Orne", eventDate: "2020-12-24" });
    expect(await prepararSaludos(WS, AHORA, deps())).toEqual({ preparados: 1, fallidos: 0 });
  });

  it("no prepara: un evento de este año, uno que no es hoy ni mañana, un nombre no reconocido ni un circuito que no es de eventos", async () => {
    trabajo("p1", { name: "XV de Orne", eventDate: "2026-12-25" });
    trabajo("p2", { name: "XV de Lola", eventDate: "2020-12-27", clientId: "cl2" });
    trabajo("p3", { name: "Ffiesta sorpresa cumple de 78 años de una abuela", eventDate: "2019-12-25", clientId: "cl3" });
    trabajo("p4", { name: "XV de Mía", eventDate: "2019-12-25", clientId: "cl4", circuitId: "cM" });
    expect(await prepararSaludos(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0 });
    expect(saludos()).toHaveLength(0);
    expect(redactar).not.toHaveBeenCalled();
  });

  it("si Claude falla no queda nada guardado y lo intenta en la corrida siguiente", async () => {
    trabajo("prF", { name: "XV de Orne", eventDate: "2020-12-25" });
    redactar.mockResolvedValueOnce({ ok: false, motivo: "la API de Claude respondió 500" });
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await prepararSaludos(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 1 });
    expect(saludos()).toHaveLength(0);
    expect(api.llamadas).toHaveLength(0);
    log.mockRestore();
    expect(await prepararSaludos(WS, AHORA, deps())).toEqual({ preparados: 1, fallidos: 0 });
  });

  it("como las tareas anuales: un trabajo cancelado, suspendido o «para revisar» no se saluda; uno terminado sí", async () => {
    const cerrado = { closedAt: ar("2021-01-15T10:00:00") };
    trabajo("pCancelado", { name: "XV de Lola", eventDate: "2020-12-25", clientId: "c1", recorrido: { ...cerrado, outcome: "CANCELADO" } });
    trabajo("pSuspendido", { name: "XV de Mía", eventDate: "2020-12-25", clientId: "c2", proyecto: { suspendedAt: AHORA } });
    trabajo("pRevisar", { name: "XV de Ana", eventDate: "2020-12-25", clientId: "c3", proyecto: { revisarDesde: AHORA } });
    trabajo("pTerminado", { name: "XV de Orne", eventDate: "2020-12-25", recorrido: { ...cerrado, outcome: "TERMINADO" } });
    expect(await prepararSaludos(WS, AHORA, deps())).toEqual({ preparados: 1, fallidos: 0 });
    expect(saludos().map((s) => s.proyectoId)).toEqual(["pTerminado"]);
  });

  it("firma con el nombre comercial del espacio y, si no tiene, con el nombre del espacio", async () => {
    trabajo("prF", { name: "XV de Orne", eventDate: "2020-12-25" });
    await prepararSaludos(WS, AHORA, deps());
    expect(redactar.mock.calls[0]![0].estudio).toBe("Espacio DNX");
    B.vaciar();
    B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, encendido: true, encendidoDesde: dia("2026-12-20"), respaldoUserId: 2, agentesEncendido: true });
    B.agregar("fotofficeWorkspaceBranding", { workspaceId: WS, publicSlug: "dnx", commercialName: "DNX Estudio" });
    B.agregar("fotofficeCircuit", { id: "cE", workspaceId: WS, name: "Eventos sociales", kind: "TRABAJO" });
    trabajo("prF", { name: "XV de Orne", eventDate: "2020-12-25" });
    await prepararSaludos(WS, AHORA, deps());
    expect(redactar.mock.calls[1]![0].estudio).toBe("DNX Estudio");
  });

  it("con el interruptor de agentes apagado no hace nada", async () => {
    B.datos.fotofficeMiDiaAjustes[0]!.agentesEncendido = false;
    trabajo("prF", { name: "XV de Orne", eventDate: "2020-12-25" });
    expect(await prepararSaludos(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0 });
    expect(saludos()).toHaveLength(0);
    expect(redactar).not.toHaveBeenCalled();
  });

  it("con agentes prendido pero «Mi día» apagado tampoco hace nada", async () => {
    B.datos.fotofficeMiDiaAjustes[0]!.encendido = false;
    trabajo("prF", { name: "XV de Orne", eventDate: "2020-12-25" });
    expect(await prepararSaludos(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0 });
    expect(saludos()).toHaveLength(0);
    expect(redactar).not.toHaveBeenCalled();
  });

  it("como mucho diez por corrida", async () => {
    expect(SALUDOS_POR_CORRIDA).toBe(10);
    for (let i = 0; i < 12; i++) trabajo(`p${i}`, { name: `XV ${i}`, eventDate: "2020-12-25", clientId: `c${i}` });
    expect(await prepararSaludos(WS, AHORA, deps())).toEqual({ preparados: 10, fallidos: 0 });
  });

  it("si la responsable no vinculó su Telegram, el saludo queda igual (para su «Mi día»)", async () => {
    B.datos.fotofficeTelegramPersona[0]!.chatId = null;
    trabajo("prF", { name: "XV de Orne", eventDate: "2020-12-25" });
    expect(await prepararSaludos(WS, AHORA, deps())).toEqual({ preparados: 1, fallidos: 0 });
    expect(api.llamadas).toHaveLength(0);
    expect(saludos()).toHaveLength(1);
  });

  it("en un espacio que no es el de los agentes, el saludo queda sólo en «Mi día» (no va al Telegram de DNX)", async () => {
    vi.stubEnv("FOTOFFICE_PERIODISTA_WORKSPACE_ID", "otro-espacio");
    trabajo("prF", { name: "XV de Orne", eventDate: "2020-12-25" });
    expect(await prepararSaludos(WS, AHORA, deps())).toEqual({ preparados: 1, fallidos: 0 });
    expect(api.llamadas).toHaveLength(0);
  });

  it("un pendiente que ya pasó 7 días de su fecha se descarta solo, sin mandar nada", async () => {
    const base = { workspaceId: WS, proyectoId: "p", tipo: "XV", texto: "Hola", creadoEn: AHORA };
    // Saludo del 17/12: el 24/12 ya pasaron 7 días. El del 18/12, todavía no.
    B.agregar("fotofficeSaludo", { ...base, id: "viejo", clientId: "a", fechaEvento: dia("2020-12-17"), anio: 2026, venceEn: new Date("2026-12-18T02:59:59.999Z") });
    B.agregar("fotofficeSaludo", { ...base, id: "reciente", clientId: "b", fechaEvento: dia("2020-12-18"), anio: 2026, venceEn: new Date("2026-12-19T02:59:59.999Z") });
    await prepararSaludos(WS, AHORA, deps());
    expect(saludos().find((s) => s.id === "viejo")).toMatchObject({ estado: "DESCARTADO", resueltoEn: AHORA, resueltoPor: null });
    expect(saludos().find((s) => s.id === "reciente")).toMatchObject({ estado: "PENDIENTE" });
    expect(api.llamadas).toHaveLength(0);
  });

  it("el pedido a Claude incluye las correcciones anteriores y los últimos textos aprobados", async () => {
    const base = { workspaceId: WS, proyectoId: "p", tipo: "BODA", fechaEvento: dia("2019-06-01"), venceEn: AHORA, creadoEn: ar("2026-06-01T10:00:00") };
    B.agregar("fotofficeSaludo", { ...base, id: "s1", clientId: "x", anio: 2026, texto: "Feliz aniversario, chicos.", estado: "APROBADO", resueltoEn: AHORA, correcciones: 2, correccionesPedidas: ["más corto", "sin emojis"] });
    B.agregar("fotofficeWorkspaceBranding", { workspaceId: WS, publicSlug: "dnx", commercialName: "DNX Estudio" });
    trabajo("prF", { name: "XV de Orne · Foto", eventDate: "2020-12-25" });
    const pedidos: unknown[] = [];
    const sistemas: string[] = [];
    const cliente: ClienteClaude = {
      beta: {
        messages: {
          create: async (body) => {
            pedidos.push(body.messages[0]!.content);
            sistemas.push(JSON.stringify(body.system));
            return { content: [{ type: "text", text: '```json\n{"texto":"¡Feliz cumple, Orne!"}\n```' }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } } as never;
          },
        },
      },
    };
    expect(await prepararSaludos(WS, AHORA, { claude: { cliente }, telegram: { fetch: api.f } })).toEqual({ preparados: 1, fallidos: 0 });
    const pedido = String(pedidos[0]);
    expect(pedido).toContain("más corto");
    expect(pedido).toContain("sin emojis");
    expect(pedido).toContain("Feliz aniversario, chicos.");
    expect(pedido).toContain("21");
    // XV: va el nombre del trabajo (ahí suele estar la quinceañera) y se aclara que el contacto puede ser la familia.
    expect(pedido).toContain("XV de Orne · Foto");
    expect(pedido).toContain("familiar");
    expect(sistemas[0]).toContain("Firmá al final: «DNX Estudio»");
    expect(sistemas[0]).not.toContain("Rosario");
    expect(saludos().find((s) => s.proyectoId === "prF")?.texto).toBe("¡Feliz cumple, Orne!");
  });
});

describe("prepararSaludos: el plazo de la corrida", () => {
  it("con menos de 60 s no redacta: el saludo queda para la corrida siguiente", async () => {
    trabajo("prF", { name: "XV de Orne · Foto", eventDate: "2020-12-25" });
    const T = 1_000_000;
    expect(await prepararSaludos(WS, AHORA, { ...deps(), limite: T + 59_000, claude: { ahora: () => T } })).toEqual({ preparados: 0, fallidos: 0 });
    expect(redactar).not.toHaveBeenCalled();
    expect(saludos()).toHaveLength(0);
  });
});
