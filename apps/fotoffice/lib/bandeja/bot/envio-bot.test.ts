import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EstadoChat } from "../reglas";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
const H = vi.hoisted(() => ({ conPermiso: new Set<number>() }));
vi.mock("@/lib/permissions/module-access", () => ({ hasModuleLevel: async (userId: number) => H.conPermiso.has(userId) }));
vi.mock("@/lib/integrations/whatsapp/credentials", () => ({ leerTokenWhatsapp: vi.fn(async () => null), hayTokenWhatsapp: vi.fn(), guardarTokenWhatsapp: vi.fn() }));

const { asignarAVentas, enviarAvisoDelBot, enviarComoBot, marcarDisponible, pasarAPersona } = await import("./envio-bot");
const { atiendeElBot, esDisponible } = await import("../reglas");

const AHORA = new Date("2026-10-20T15:00:00.000Z");
const hace = (min: number) => new Date(AHORA.getTime() - min * 60_000);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- la base en memoria tipa el cliente como mapa suelto
const P = B.prisma as Record<string, any>;
const mensajes = () => B.datos.fotofficeWaMensaje;
const chats = () => B.datos.fotofficeWaChat;

async function escenario(chatExtra: Record<string, unknown> = {}) {
  await P.fotofficeWaConexion.create({ data: { workspaceId: "w1", modo: "SIMULADO" } });
  const chat = await P.fotofficeWaChat.create({
    data: { workspaceId: "w1", waId: "5493413419869", ultimoMensajeEn: hace(1), ultimoEntranteEn: hace(1), ...chatExtra },
  });
  const m = await P.fotofficeWaMensaje.create({
    data: { workspaceId: "w1", chatId: chat.id, direccion: "ENTRANTE", autor: "CLIENTE", tipo: "TEXTO", texto: "hola", estadoEnvio: "RECIBIDO", createdAt: hace(1) },
  });
  return { chatId: chat.id as string, ultimo: m.id as string };
}

beforeEach(() => {
  B.vaciar();
  H.conPermiso = new Set();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("enviarComoBot", () => {
  it("guarda el mensaje del bot y en modo prueba queda SIMULADO", async () => {
    const { chatId, ultimo } = await escenario();
    expect(await enviarComoBot("w1", chatId, "¡Hola! ¿En qué te ayudo?", { ultimoMensajeId: ultimo }, { ahora: AHORA })).toBe("simulado");
    const bot = mensajes().find((m) => m.autor === "BOT");
    expect(bot).toMatchObject({ direccion: "SALIENTE", autorLabel: "Bot", texto: "¡Hola! ¿En qué te ayudo?", estadoEnvio: "SIMULADO" });
    expect(chats()[0].ultimoMensajeTexto).toContain("Hola");
  });

  it("no envía si entró otro mensaje mientras pensaba", async () => {
    const { chatId, ultimo } = await escenario();
    await P.fotofficeWaMensaje.create({
      data: { workspaceId: "w1", chatId, direccion: "ENTRANTE", autor: "CLIENTE", tipo: "TEXTO", texto: "otra cosa", estadoEnvio: "RECIBIDO", createdAt: AHORA },
    });
    expect(await enviarComoBot("w1", chatId, "respuesta vieja", { ultimoMensajeId: ultimo }, { ahora: AHORA })).toBe("omitido");
    expect(mensajes().some((m) => m.autor === "BOT")).toBe(false);
  });

  it("no envía si una persona tomó el chat", async () => {
    const { chatId, ultimo } = await escenario({ estado: "HUMANO", asignadoUserId: 7 });
    expect(await enviarComoBot("w1", chatId, "hola", { ultimoMensajeId: ultimo }, { ahora: AHORA })).toBe("omitido");
  });

  it("no envía fuera de la ventana de 24 h", async () => {
    const { chatId, ultimo } = await escenario({ ultimoEntranteEn: new Date(AHORA.getTime() - 25 * 3_600_000) });
    expect(await enviarComoBot("w1", chatId, "hola", { ultimoMensajeId: ultimo }, { ahora: AHORA })).toBe("omitido");
  });
});

describe("enviarAvisoDelBot", () => {
  it("sale aunque una persona tenga el chat y el cliente haya escrito después, y queda como mensaje del bot", async () => {
    const { chatId } = await escenario({ estado: "HUMANO", asignadoUserId: 7 });
    await P.fotofficeWaMensaje.create({
      data: { workspaceId: "w1", chatId, direccion: "ENTRANTE", autor: "CLIENTE", tipo: "TEXTO", texto: "¿y?", estadoEnvio: "RECIBIDO", createdAt: AHORA },
    });
    expect(await enviarAvisoDelBot("w1", chatId, "¡Listo! Te esperamos el jueves.", { ahora: AHORA })).toBe("simulado");
    expect(mensajes().find((m) => m.autor === "BOT")).toMatchObject({ direccion: "SALIENTE", texto: "¡Listo! Te esperamos el jueves.", estadoEnvio: "SIMULADO" });
  });

  it("con el chat tomado por una persona deja también la nota que le explica lo que salió", async () => {
    const { chatId } = await escenario({ estado: "HUMANO", asignadoUserId: 7 });
    expect(await enviarAvisoDelBot("w1", chatId, "¡Listo!", { ahora: AHORA, notaSiLoAtiendeUnaPersona: "Confirmado por Eve desde el grupo de Lavalle 525" })).toBe("simulado");
    expect(mensajes().filter((m) => m.direccion === "SISTEMA").map((m) => m.texto)).toEqual(["Confirmado por Eve desde el grupo de Lavalle 525"]);
  });

  it("si lo atiende el bot, la nota no hace falta", async () => {
    const { chatId } = await escenario();
    await enviarAvisoDelBot("w1", chatId, "¡Listo!", { ahora: AHORA, notaSiLoAtiendeUnaPersona: "Confirmado por Eve" });
    expect(mensajes().some((m) => m.direccion === "SISTEMA")).toBe(false);
  });

  it("a un número que el bot nunca atiende no le escribe", async () => {
    const { chatId } = await escenario({ botExcluido: true });
    expect(await enviarAvisoDelBot("w1", chatId, "¡Listo!", { ahora: AHORA })).toBe("omitido");
    expect(mensajes().some((m) => m.autor === "BOT")).toBe(false);
  });

  it("fuera de la ventana de 24 h no sale", async () => {
    const { chatId } = await escenario({ ultimoEntranteEn: new Date(AHORA.getTime() - 25 * 3_600_000) });
    expect(await enviarAvisoDelBot("w1", chatId, "hola", { ahora: AHORA })).toBe("omitido");
    expect(mensajes().some((m) => m.autor === "BOT")).toBe(false);
  });
});

describe("enviarComoBot tras una propuesta del punto", () => {
  it("la propuesta «[el punto propone: …]» cuenta como el mensaje a contestar; otro aviso del sistema, no", async () => {
    const { chatId } = await escenario();
    const sis = (texto: string, ms: number) =>
      P.fotofficeWaMensaje.create({ data: { workspaceId: "w1", chatId, direccion: "SISTEMA", autor: "SISTEMA", tipo: "TEXTO", texto, createdAt: new Date(AHORA.getTime() - ms) } });
    const propuesta = await sis("[el punto propone: viernes 18]", 30_000);
    await sis("Tomó el chat Camila", 20_000);
    expect(await enviarComoBot("w1", chatId, "¿Te queda bien el viernes a las 18?", { ultimoMensajeId: propuesta.id }, { ahora: AHORA })).toBe("simulado");
  });
});

describe("pasarAPersona", () => {
  it("deja el chat para una persona y lo anota", async () => {
    const { chatId } = await escenario();
    await pasarAPersona("w1", chatId, "presupuesto de boda", AHORA, "atencion", { responsable: async () => null });
    expect(chats()[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: null, botPausadoHasta: null });
    expect(mensajes().find((m) => m.direccion === "SISTEMA")?.texto).toBe("El bot pasó el chat a una persona: presupuesto de boda");
  });

  it("se lo asigna al responsable del destino, que lo ve como nuevo", async () => {
    const { chatId } = await escenario();
    const responsable = vi.fn(async () => ({ userId: 1123, nombre: "Eve" }));
    await pasarAPersona("w1", chatId, "retira su VHS en Lavalle", AHORA, "punto", { responsable });
    expect(responsable).toHaveBeenCalledWith("w1", chatId, "punto");
    expect(chats()[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: 1123, derivadoSinVerUserId: 1123 });
    expect(mensajes().find((m) => m.direccion === "SISTEMA")?.texto).toBe("El bot pasó el chat a una persona (Eve): retira su VHS en Lavalle");
  });

  it("un pase común nunca queda como consulta de evento", async () => {
    const { chatId } = await escenario({ estado: "BOT" });
    await pasarAPersona("w1", chatId, "reclamo", AHORA, "atencion", { responsable: async () => ({ userId: 3, nombre: "Ana" }) });
    expect(chats()[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: 3, motivoPase: null });
  });

  it("una consulta marcada en Disponibles (tope, falla del bot…) queda HUMANO sin asignar y sigue en Disponibles", async () => {
    const { chatId } = await escenario({ estado: "BOT", motivoPase: "EVENTO" });
    await pasarAPersona("w1", chatId, "el bot no pudo responder", AHORA, "atencion", { responsable: async () => ({ userId: 3, nombre: "Ana" }) });
    const chat = chats()[0];
    expect(chat).toMatchObject({ estado: "HUMANO", asignadoUserId: null, botPausadoHasta: null, motivoPase: "EVENTO" });
    expect(chat.derivadoSinVerUserId ?? null).toBeNull();
    expect(esDisponible(chat as unknown as EstadoChat)).toBe(true);
    expect(atiendeElBot(chat as unknown as EstadoChat, AHORA)).toBe(false);
    expect(mensajes().find((m) => m.direccion === "SISTEMA")?.texto).toBe("El bot pasó el chat a una persona: el bot no pudo responder");
  });

  it("si mientras tanto alguien tomó el chat, no lo toca", async () => {
    const { chatId } = await escenario({ estado: "HUMANO", asignadoUserId: 5, motivoPase: "EVENTO", vendedorUserId: 5, tomadoEn: hace(1) });
    await pasarAPersona("w1", chatId, "el bot no pudo responder", AHORA, "atencion", { responsable: async () => ({ userId: 3, nombre: "Ana" }) });
    expect(chats()[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: 5, motivoPase: "EVENTO", vendedorUserId: 5 });
    expect(mensajes().some((m) => m.direccion === "SISTEMA")).toBe(false);
  });
});

describe("asignarAVentas", () => {
  it("una consulta de evento queda asignada como hoy, marcada EVENTO y sin vendedora", async () => {
    const { chatId } = await escenario();
    await asignarAVentas("w1", chatId, { userId: 7, nombre: "Giuli" }, "fecha completa", AHORA);
    expect(chats()[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: 7, botPausadoHasta: null, motivoPase: "EVENTO" });
    expect(chats()[0].vendedorUserId ?? null).toBeNull();
    expect(mensajes().find((m) => m.direccion === "SISTEMA")?.texto).toBe("El bot pasó el chat a una persona (Giuli): fecha completa");
  });

  it("si el pase no es de un evento (CompraMeLaFoto), motivoPase queda vacío", async () => {
    const { chatId } = await escenario({ motivoPase: "EVENTO" });
    await asignarAVentas("w1", chatId, { userId: 1, nombre: "Daniel" }, "CompraMeLaFoto: descarga", AHORA, false);
    expect(chats()[0]).toMatchObject({ asignadoUserId: 1, motivoPase: null });
  });
});

describe("marcarDisponible", () => {
  it("marca la consulta de evento: sigue en BOT y sin asignar, deja el SISTEMA y arma el resumen en segundo plano", async () => {
    const { chatId } = await escenario({ estado: "BOT", asignadoUserId: null, botPausadoHasta: null, tomadoEn: hace(5), liberarSiSinRespuestaEn: hace(1) });
    const resumir = vi.fn(async () => "resumen");
    await marcarDisponible("w1", chatId, "x".repeat(400), AHORA, { resumir });
    const chat = chats()[0];
    expect(chat).toMatchObject({ estado: "BOT", asignadoUserId: null, botPausadoHasta: null, motivoPase: "EVENTO", tomadoEn: null, liberarSiSinRespuestaEn: null });
    expect(esDisponible(chat as unknown as EstadoChat)).toBe(true);
    expect(atiendeElBot(chat as unknown as EstadoChat, AHORA)).toBe(true);
    const sis = mensajes().find((m) => m.direccion === "SISTEMA");
    const textoSis = String(sis?.texto ?? "");
    expect(textoSis.startsWith("El bot marcó la consulta como disponible para el equipo: xxx")).toBe(true);
    expect(textoSis.length).toBeLessThanOrEqual(300);
    expect(sis?.createdAt).toEqual(new Date(AHORA.getTime() + 2));
    await vi.waitFor(() => expect(resumir).toHaveBeenCalledWith("w1", chatId));
  });

  it("si ya estaba marcada deja «Pendiente para el equipo» sin rehacer el resumen", async () => {
    const { chatId } = await escenario({ estado: "BOT", asignadoUserId: null });
    const resumir = vi.fn(async () => null);
    await marcarDisponible("w1", chatId, "boda", AHORA, { resumir });
    await marcarDisponible("w1", chatId, "y".repeat(400), new Date(AHORA.getTime() + 1000), { resumir });
    const sis = mensajes().filter((m) => m.direccion === "SISTEMA").map((m) => String(m.texto));
    expect(sis).toHaveLength(2);
    expect(sis[1].startsWith("Pendiente para el equipo: yyy")).toBe(true);
    expect(sis[1].length).toBeLessThanOrEqual(300);
    expect(chats()[0]).toMatchObject({ estado: "BOT", asignadoUserId: null, motivoPase: "EVENTO" });
    await vi.waitFor(() => expect(resumir).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 10));
    expect(resumir).toHaveBeenCalledTimes(1);
  });

  it("si la consulta abierta del cliente ya tiene dueña, le asigna el chat a ella (como el pase a ventas), con la nota", async () => {
    B.agregar("serviceSalesLead", { id: "l1", workspaceId: "w1", status: "NEW" });
    B.agregar("fotofficeConsulta", { id: "co1", workspaceId: "w1", leadId: "l1", clientId: "c1", vendedoraUserId: 4 });
    B.agregar("workspaceMembership", { id: "m4", workspaceId: "w1", userId: 4, role: "WORKSPACE_MEMBER" });
    B.agregar("user", { id: 4, name: "Sabi", email: "sabi@dnx.test" });
    H.conPermiso.add(4);
    const { chatId } = await escenario({ estado: "BOT", asignadoUserId: null, clientId: "c1" });
    const resumir = vi.fn(async () => null);
    await marcarDisponible("w1", chatId, "boda", AHORA, { resumir });
    expect(chats()[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: 4, botPausadoHasta: null, motivoPase: "EVENTO" });
    expect(esDisponible(chats()[0] as unknown as EstadoChat)).toBe(false);
    expect(mensajes().filter((m) => m.direccion === "SISTEMA").map((m) => m.texto)).toEqual(["El bot pasó el chat a una persona (Sabi): boda"]);
    expect(resumir).not.toHaveBeenCalled();
  });

  it("si la dueña ya no puede serlo (sin permiso o fuera del equipo), la marca como Disponible normal", async () => {
    B.agregar("serviceSalesLead", { id: "l1", workspaceId: "w1", status: "NEW" });
    B.agregar("fotofficeConsulta", { id: "co1", workspaceId: "w1", leadId: "l1", clientId: "c1", vendedoraUserId: 4 });
    B.agregar("workspaceMembership", { id: "m4", workspaceId: "w1", userId: 4, role: "WORKSPACE_MEMBER" });
    const { chatId } = await escenario({ estado: "BOT", asignadoUserId: null, clientId: "c1" });
    const resumir = vi.fn(async () => null);
    await marcarDisponible("w1", chatId, "boda", AHORA, { resumir });
    expect(chats()[0]).toMatchObject({ estado: "BOT", asignadoUserId: null, motivoPase: "EVENTO" });
    expect(String(mensajes().find((m) => m.direccion === "SISTEMA")?.texto)).toMatch(/^El bot marcó la consulta como disponible/);
    await vi.waitFor(() => expect(resumir).toHaveBeenCalledWith("w1", chatId));
  });

  it("si mientras tanto la tomó una persona, no la toca", async () => {
    const { chatId } = await escenario({ estado: "HUMANO", asignadoUserId: 4 });
    const resumir = vi.fn(async () => null);
    await marcarDisponible("w1", chatId, "boda", AHORA, { resumir });
    expect(chats()[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: 4 });
    expect(chats()[0].motivoPase ?? null).toBeNull();
    expect(resumir).not.toHaveBeenCalled();
  });

  it("un chat de otro workspace no se toca ni se resume", async () => {
    const { chatId } = await escenario();
    const resumir = vi.fn(async () => null);
    await marcarDisponible("w2", chatId, "boda", AHORA, { resumir });
    expect(chats()[0].motivoPase ?? null).toBeNull();
    expect(resumir).not.toHaveBeenCalled();
  });
});

describe("enviarComoBot en Instagram", () => {
  it("le pasa el canal del chat al envío y guarda el mid aunque el eco ya lo haya puesto", async () => {
    const { chatId, ultimo } = await escenario({ canal: "INSTAGRAM", waId: "5550001" });
    const enviar = vi.fn(async () => {
      const m = mensajes().find((x) => x.autor === "BOT");
      Object.assign(m!, { waMessageId: "m_eco" });
      return { ok: true as const, simulado: false as const, waMessageId: "m_eco" };
    });
    expect(await enviarComoBot("w1", chatId, "¡Hola!", { ultimoMensajeId: ultimo }, { ahora: AHORA, enviar })).toBe("enviado");
    const [, destino, , , canal] = enviar.mock.calls[0] as unknown as [unknown, string, string, unknown, string];
    expect([destino, canal]).toEqual(["5550001", "INSTAGRAM"]);
    expect(mensajes().find((m) => m.autor === "BOT")).toMatchObject({ estadoEnvio: "ENVIADO", waMessageId: "m_eco" });
  });

  it("si otra fila ya tiene ese mid, el mensaje del bot queda ENVIADO igual", async () => {
    const { chatId, ultimo } = await escenario({ canal: "INSTAGRAM", waId: "5550001" });
    await P.fotofficeWaMensaje.create({ data: { workspaceId: "w1", chatId, direccion: "SALIENTE", autor: "CELULAR", tipo: "TEXTO", texto: "x", estadoEnvio: "ENVIADO", waMessageId: "m_dup", createdAt: hace(5) } });
    const enviar = vi.fn(async () => ({ ok: true as const, simulado: false as const, waMessageId: "m_dup" }));
    expect(await enviarComoBot("w1", chatId, "¡Hola!", { ultimoMensajeId: ultimo }, { ahora: AHORA, enviar })).toBe("enviado");
    expect(mensajes().find((m) => m.autor === "BOT")).toMatchObject({ estadoEnvio: "ENVIADO", waMessageId: null });
  });
});
