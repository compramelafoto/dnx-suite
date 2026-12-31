import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
const H = vi.hoisted(() => ({ conPermiso: new Set<number>() }));

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null } }));
// Trae el SDK de Claude, que no está instalado acá: las pruebas pasan un redactor falso.
vi.mock("@repo/dnx-bot", () => ({ Anthropic: class {} }));
vi.mock("@/lib/permissions/module-access", () => ({ hasModuleLevel: async (userId: number) => H.conPermiso.has(userId) }));

const { resolverSeguimiento, TEXTOS_SEGUIMIENTO, MAX_CORRECCIONES_SEGUIMIENTO } = await import("./resolver");
const { TEXTO_YA_RESUELTA } = await import("../catalogo");
const { waIdDe } = await import("../../bandeja/telefono");
import type { enviarAvisoPorWhatsapp } from "../../bandeja/aviso-sistema";
import type { enviarPlantilla } from "../../bandeja/plantilla-meta";
import type { enviarCorreoDeSeguimiento } from "../../presupuestos/seguimiento";
import type { RedactarSeguimiento } from "./redactor";

const WS = "ws-1";
const DUENA = 995;
const OTRA = 997;
const DUENO = 1;
const TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";
/** Un instante en hora argentina. */
const ar = (s: string) => new Date(`${s}-03:00`);
/** Una columna `@db.Date`: medianoche UTC de ese día. */
const dia = (s: string) => new Date(`${s}T00:00:00.000Z`);
const AHORA = ar("2027-01-10T10:00:00");
const HORA = 3_600_000;
const TELEFONO = "341 555-1001";
const WA = waIdDe(TELEFONO)!;
const TEXTO_CLAUDE = "Hola Laura, ¿cómo estás? Te escribimos por la propuesta para tus XV. DNX Estudio";
const TEXTO_NUEVO = "Hola Laura, retomamos la propuesta de tus XV. Versión más corta. DNX Estudio";
const URL_PRESUPUESTO = "https://app.fotoffice.test/w/dnx/presupuesto/";

function botApi() {
  const llamadas: { metodo: string; cuerpo: Record<string, unknown> }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    llamadas.push({ metodo: String(url).split("/").pop()!, cuerpo: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 88 } }), { status: 200 });
  }) as typeof fetch;
  return { f, llamadas };
}

let api = botApi();
let redactar = vi.fn<RedactarSeguimiento>(async () => ({ ok: true, texto: TEXTO_NUEVO }));
let enviarTexto = vi.fn<typeof enviarAvisoPorWhatsapp>(async () => "ENVIADO");
let enviarPlantillaFalsa = vi.fn<typeof enviarPlantilla>(async () => ({ ok: true, simulado: false, waMessageId: "wamid.1" }));
let enviarCorreo = vi.fn<typeof enviarCorreoDeSeguimiento>(async () => "ENVIADO");
const chatTelegram = { token: TOKEN, chatId: "9950" };
const deps = (extra: { plantilla2Aprobada?: boolean; enganchar?: (ws: string) => Promise<unknown> } = {}) => ({
  redactar, telegram: { fetch: api.f }, chat: chatTelegram, ahora: () => AHORA, enviarTexto, enviarPlantilla: enviarPlantillaFalsa, enviarCorreo, ...extra,
});

/** La consulta «l1» de Laura (contacto «c1») con su presupuesto «p1» VISTO (versión «v1»). */
function consulta(d: { telefono?: string | null; email?: string | null; status?: string; presupuesto?: string; validUntil?: Date; aceptado?: boolean } = {}) {
  const creada = ar("2027-01-02T10:00:00");
  B.agregar("client", { id: "c1", workspaceId: WS, firstName: "Laura", lastName: "Gómez", businessName: null, phone: d.telefono === undefined ? TELEFONO : d.telefono, email: d.email ?? null });
  B.agregar("serviceSalesLead", { id: "l1", workspaceId: WS, name: "Lead 1", eventType: "XV", status: d.status ?? "QUOTED", createdAt: creada });
  B.agregar("fotofficeConsulta", { id: "fc1", workspaceId: WS, leadId: "l1", clientId: "c1", categoryId: "cat1", createdAt: creada, vendedoraUserId: DUENA, eventStartsAt: ar("2027-03-14T21:00:00") });
  B.agregar("fotofficePresupuesto", {
    id: "p1", workspaceId: WS, consultaLeadId: "l1", clientId: "c1", status: d.presupuesto ?? "VISTO", currentVersionId: "v1",
    acceptedVersionId: d.aceptado ? "v1" : null, validUntil: d.validUntil ?? dia("2027-01-20"), createdAt: creada,
  });
  B.agregar("fotofficePresupuestoVersion", { id: "v1", workspaceId: WS, presupuestoId: "p1", number: 1, items: [], totals: {}, sentAt: ar("2027-01-05T10:00:00") });
  B.agregar("fotofficePresupuestoVista", { id: "vi1", workspaceId: WS, versionId: "v1", viewedAt: ar("2027-01-08T15:00:00") });
}

/** El chat de WhatsApp de Laura, con su último mensaje hace `horas`. */
function chat(horas: number, d: Record<string, unknown> = {}) {
  B.agregar("fotofficeWaChat", {
    id: "ch1", workspaceId: WS, canal: "WHATSAPP", waId: WA, clientId: "c1", estado: "BOT",
    ultimoEntranteEn: new Date(AHORA.getTime() - horas * HORA), ultimoMensajeEn: new Date(AHORA.getTime() - horas * HORA), ...d,
  });
}

/** La propuesta «s1» ya guardada (por omisión, paso 1 con el texto de Claude). */
function seguimiento(d: Record<string, unknown> = {}) {
  B.agregar("fotofficeSeguimiento", {
    id: "s1", workspaceId: WS, consultaLeadId: "l1", presupuestoId: "p1", versionId: "v1", duenaUserId: DUENA, paso: 1, texto: TEXTO_CLAUDE,
    dia: dia("2027-01-10"), venceEn: new Date(AHORA.getTime() + 48 * HORA), creadaEn: ar("2027-01-10T08:00:00"), ...d,
  });
}

beforeEach(() => {
  B.vaciar();
  api = botApi();
  redactar = vi.fn<RedactarSeguimiento>(async () => ({ ok: true, texto: TEXTO_NUEVO }));
  enviarTexto = vi.fn<typeof enviarAvisoPorWhatsapp>(async () => "ENVIADO");
  enviarPlantillaFalsa = vi.fn<typeof enviarPlantilla>(async () => ({ ok: true, simulado: false, waMessageId: "wamid.1" }));
  enviarCorreo = vi.fn<typeof enviarCorreoDeSeguimiento>(async () => "ENVIADO");
  H.conPermiso = new Set([DUENA, OTRA]);
  vi.stubEnv("FOTOFFICE_PERIODISTA_WORKSPACE_ID", WS);
  vi.stubEnv("TELEGRAM_AGENTES_BOT_TOKEN", TOKEN);
  vi.stubEnv("FOTOFFICE_SEGUIMIENTO_PLANTILLA_2", "");
  vi.stubEnv("PRESUPUESTO_TOKEN_SECRET", "clave-de-prueba");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.fotoffice.test");
  B.agregar("workspaceMembership", { id: "m995", workspaceId: WS, userId: DUENA, role: "WORKSPACE_MEMBER" });
  B.agregar("workspaceMembership", { id: "m997", workspaceId: WS, userId: OTRA, role: "WORKSPACE_MEMBER" });
  B.agregar("workspaceMembership", { id: "m1", workspaceId: WS, userId: DUENO, role: "WORKSPACE_OWNER" });
  B.agregar("user", { id: DUENA, name: "Sabi", email: "sabi@dnx.test" });
  B.agregar("user", { id: OTRA, name: "Cami", email: "cami@dnx.test" });
  B.agregar("user", { id: DUENO, name: "Daniel", email: "daniel@dnx.test" });
  B.agregar("fotofficeTelegramPersona", { workspaceId: WS, userId: DUENA, chatId: "9950" });
  B.agregar("fotofficeWaConexion", { workspaceId: WS, modo: "REAL", phoneNumberId: "111" });
  B.agregar("fotofficeWorkspaceBranding", { workspaceId: WS, publicSlug: "dnx", commercialName: "DNX Estudio" });
  B.agregar("workspace", { id: WS, name: "Espacio DNX" });
  B.agregar("fotofficeConsultaCategoria", { id: "cat1", workspaceId: WS, name: "XV", group: "Eventos" });
  B.agregar("fotofficeAgenteMensaje", { workspaceId: WS, agente: "SEGUIMIENTO", refId: "s1", chatId: "9950", messageId: 71, tipo: "PROPUESTA" });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const fila = () => B.datos.fotofficeSeguimiento.find((f) => f.id === "s1")!;
const presupuesto = () => B.datos.fotofficePresupuesto.find((p) => p.id === "p1")!;
const sinEnvios = () => {
  expect(enviarTexto).not.toHaveBeenCalled();
  expect(enviarPlantillaFalsa).not.toHaveBeenCalled();
  expect(enviarCorreo).not.toHaveBeenCalled();
};

describe("resolverSeguimiento: aprobar", () => {
  it("con la ventana abierta: manda el texto con el enlace por la Bandeja y apaga el plazo de 24 h de la dueña", async () => {
    consulta();
    seguimiento();
    chat(2, { estado: "HUMANO", asignadoUserId: DUENA, liberarSiSinRespuestaEn: new Date(AHORA.getTime() + 20 * HORA) });
    const r = await resolverSeguimiento("s1", "APROBAR", { userId: DUENA }, deps());
    expect(r).toEqual({ ok: true, texto: TEXTOS_SEGUIMIENTO.enviado });

    expect(enviarTexto).toHaveBeenCalledTimes(1);
    const [ws, waId, texto, opciones] = enviarTexto.mock.calls[0]!;
    expect([ws, waId, opciones]).toEqual([WS, WA, { autor: "Seguimiento" }]);
    expect(texto.startsWith(TEXTO_CLAUDE)).toBe(true);
    expect(texto.split("\n").pop()!.startsWith(URL_PRESUPUESTO)).toBe(true);
    expect(enviarPlantillaFalsa).not.toHaveBeenCalled();

    expect(fila()).toMatchObject({ estado: "ENVIADA", via: "TEXTO", resueltaPor: DUENA, resueltaEn: AHORA, error: null });
    expect(B.datos.fotofficeWaChat[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: DUENA, liberarSiSinRespuestaEn: null });
  });

  it("sin la ventana, paso 1: sale la plantilla seguimiento_cotizacion, queda en el chat y el bot se pausa", async () => {
    consulta();
    seguimiento({ texto: "" });
    chat(30);
    const r = await resolverSeguimiento("s1", "APROBAR", { userId: DUENA }, deps());
    expect(r).toEqual({ ok: true, texto: TEXTOS_SEGUIMIENTO.enviadoPlantilla });

    expect(enviarTexto).not.toHaveBeenCalled();
    expect(enviarPlantillaFalsa).toHaveBeenCalledTimes(1);
    const [, waId, plantilla] = enviarPlantillaFalsa.mock.calls[0]!;
    expect(waId).toBe(WA);
    expect(plantilla).toMatchObject({ nombre: "seguimiento_cotizacion", idioma: "es_AR", cuerpo: ["Laura", "tus 15"] });
    expect(plantilla.boton!.startsWith("w/dnx/presupuesto/")).toBe(true);

    expect(fila()).toMatchObject({ estado: "ENVIADA", via: "PLANTILLA" });
    const mensajes = B.datos.fotofficeWaMensaje;
    expect(mensajes.find((m) => m.tipo === "PLANTILLA")).toMatchObject({ autorLabel: "Seguimiento", direccion: "SALIENTE", estadoEnvio: "ENVIADO" });
    expect(B.datos.fotofficeWaChat[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: null });
    expect(B.datos.fotofficeWaChat[0]!.botPausadoHasta).toBeInstanceOf(Date);
    expect(mensajes.filter((m) => m.direccion === "SISTEMA").map((m) => m.texto)).toEqual(["Seguimiento enviado por Sabi. El bot vuelve a atender en 4 h."]);
  });

  it("chat que ya atiende la dueña: no se pausa ni se toca su estado", async () => {
    consulta();
    seguimiento();
    chat(2, { estado: "HUMANO", asignadoUserId: DUENA });
    expect(await resolverSeguimiento("s1", "APROBAR", { userId: DUENA }, deps())).toMatchObject({ ok: true });
    expect(B.datos.fotofficeWaChat[0]).toMatchObject({ estado: "HUMANO", asignadoUserId: DUENA, botPausadoHasta: null });
  });

  it("paso 2 sin la ventana y sin la plantilla 2 aprobada: queda pendiente y no sale nada", async () => {
    consulta();
    seguimiento({ paso: 2, texto: "" });
    chat(30);
    const r = await resolverSeguimiento("s1", "APROBAR", { userId: DUENA }, deps({ plantilla2Aprobada: false }));
    expect(r).toEqual({ ok: false, texto: TEXTOS_SEGUIMIENTO.sinPlantilla2 });
    expect(fila()).toMatchObject({ estado: "PENDIENTE" });
    sinEnvios();
  });

  it("paso 2 sin la ventana con la plantilla 2 aprobada: sale segundo_seguimiento_cotizacion", async () => {
    consulta();
    seguimiento({ paso: 2, texto: "" });
    chat(30);
    expect(await resolverSeguimiento("s1", "APROBAR", { userId: DUENA }, deps({ plantilla2Aprobada: true }))).toMatchObject({ ok: true });
    expect(enviarPlantillaFalsa.mock.calls[0]![2]).toMatchObject({ nombre: "segundo_seguimiento_cotizacion" });
  });

  it("presupuesto vencido: se renueva a hoy + 15 días, con la nota de quién lo renovó, y sale", async () => {
    consulta({ validUntil: dia("2027-01-05") });
    seguimiento();
    chat(2);
    const r = await resolverSeguimiento("s1", "APROBAR", { userId: DUENA }, deps());
    expect(r).toEqual({ ok: true, texto: TEXTOS_SEGUIMIENTO.renovadoYEnviado });
    expect(presupuesto()).toMatchObject({ validUntil: dia("2027-01-25"), status: "VISTO" });
    expect(B.datos.fotofficeNote).toEqual([expect.objectContaining({ workspaceId: WS, clientId: "c1", authorUserId: DUENA, authorLabel: "Sabi" })]);
    expect(String(B.datos.fotofficeNote[0]!.body)).toContain("Renovado por Sabi");
    expect(fila()).toMatchObject({ estado: "ENVIADA" });
  });

  it("presupuesto ya marcado VENCIDO: vuelve a la vida (visto, porque lo había abierto) con la validez nueva", async () => {
    consulta({ validUntil: dia("2027-01-05"), presupuesto: "VENCIDO" });
    seguimiento();
    chat(2);
    expect(await resolverSeguimiento("s1", "APROBAR", { userId: DUENA }, deps())).toEqual({ ok: true, texto: TEXTOS_SEGUIMIENTO.renovadoYEnviado });
    expect(presupuesto()).toMatchObject({ validUntil: dia("2027-01-25"), status: "VISTO" });
  });

  it("vencido con el envío fallando: la renovación queda igual y la propuesta vuelve a pendiente", async () => {
    consulta({ validUntil: dia("2027-01-05") });
    seguimiento();
    chat(2);
    enviarTexto = vi.fn<typeof enviarAvisoPorWhatsapp>(async () => "FALLO");
    const r = await resolverSeguimiento("s1", "APROBAR", { userId: DUENA }, deps());
    expect(r).toEqual({ ok: false, texto: TEXTOS_SEGUIMIENTO.fallo });
    expect(presupuesto()).toMatchObject({ validUntil: dia("2027-01-25") });
    expect(fila()).toMatchObject({ estado: "PENDIENTE", error: "FALLO", resueltaEn: null, resueltaPor: null });
  });

  it("el cliente contestó antes de aprobar: no sale nada y ya no hace falta", async () => {
    consulta();
    seguimiento();
    chat(1);
    B.agregar("fotofficeWaMensaje", { id: "m-in", workspaceId: WS, chatId: "ch1", direccion: "ENTRANTE", autor: "CLIENTE", texto: "¡Hola! Sí, me interesa", createdAt: ar("2027-01-10T09:00:00") });
    const r = await resolverSeguimiento("s1", "APROBAR", { userId: DUENA }, deps());
    expect(r).toEqual({ ok: true, texto: "Ya no hace falta: Laura Gómez ya contestó." });
    expect(TEXTOS_SEGUIMIENTO.yaContesto).toBe("Ya no hace falta: <nombre> ya contestó.");
    expect(fila()).toMatchObject({ estado: "YA_NO_HACE_FALTA", resueltaEn: AHORA });
    sinEnvios();
  });

  it("la consulta se cerró o el presupuesto se aceptó: ya no hace falta", async () => {
    consulta({ aceptado: true });
    seguimiento();
    chat(2);
    expect(await resolverSeguimiento("s1", "APROBAR", { userId: DUENA }, deps())).toEqual({ ok: true, texto: TEXTOS_SEGUIMIENTO.yaNoAbierta });
    expect(fila()).toMatchObject({ estado: "YA_NO_HACE_FALTA" });
    sinEnvios();
  });

  it("sin WhatsApp y con correo: sale el correo de seguimiento", async () => {
    consulta({ telefono: null, email: "laura@example.com" });
    seguimiento({ texto: "" });
    const r = await resolverSeguimiento("s1", "APROBAR", { userId: DUENA }, deps());
    expect(r).toEqual({ ok: true, texto: TEXTOS_SEGUIMIENTO.porCorreo });
    expect(enviarCorreo).toHaveBeenCalledWith(WS, "p1", 0);
    expect(fila()).toMatchObject({ estado: "ENVIADA", via: "CORREO" });
  });

  it("sin WhatsApp, con correo, pero el correo automático apagado: el texto para copiar, diciendo por qué", async () => {
    consulta({ telefono: null, email: "laura@example.com" });
    seguimiento({ texto: "" });
    enviarCorreo = vi.fn<typeof enviarCorreoDeSeguimiento>(async () => "SALTEADO");
    const r = await resolverSeguimiento("s1", "APROBAR", { userId: DUENA }, deps());
    expect(r).toMatchObject({ ok: true, texto: TEXTOS_SEGUIMIENTO.correoApagado });
    expect(r.copiar).toContain(URL_PRESUPUESTO);
    expect(fila()).toMatchObject({ estado: "ENVIADA", via: "COPIA" });
  });

  it("para copiar con el presupuesto vencido: la respuesta dice que quedó renovado", async () => {
    consulta({ telefono: null, validUntil: dia("2027-01-05") });
    seguimiento({ texto: "" });
    const r = await resolverSeguimiento("s1", "APROBAR", { userId: DUENA }, deps());
    expect(r).toEqual({ ok: true, texto: "✅ Listo, quedó anotado como enviado a mano. El presupuesto quedó renovado 15 días." });
    expect(presupuesto()).toMatchObject({ validUntil: dia("2027-01-25") });
  });

  it("sin WhatsApp ni correo: el texto para copiar", async () => {
    consulta({ telefono: null });
    seguimiento({ texto: "" });
    const r = await resolverSeguimiento("s1", "APROBAR", { userId: DUENA }, deps());
    // Ya lo mandó ella: no se le devuelve el texto, para que no salga dos veces.
    expect(r).toEqual({ ok: true, texto: "✅ Listo, quedó anotado como enviado a mano." });
    expect(fila()).toMatchObject({ estado: "ENVIADA", via: "COPIA" });
    sinEnvios();
  });

  it("quien no es la dueña ni el dueño ni un administrador no puede aprobar", async () => {
    consulta();
    seguimiento();
    chat(2);
    expect(await resolverSeguimiento("s1", "APROBAR", { userId: OTRA }, deps())).toEqual({ ok: false, texto: TEXTOS_SEGUIMIENTO.noEsTuya });
    expect(fila()).toMatchObject({ estado: "PENDIENTE" });
    sinEnvios();
  });

  it("una dueña que ya no puede serlo (se fue del equipo o perdió el permiso) no puede resolver", async () => {
    consulta();
    seguimiento();
    chat(2);
    H.conPermiso.delete(DUENA);
    expect(await resolverSeguimiento("s1", "APROBAR", { userId: DUENA }, deps())).toEqual({ ok: false, texto: TEXTOS_SEGUIMIENTO.noEsTuya });
    H.conPermiso.add(DUENA);
    B.datos.workspaceMembership.splice(B.datos.workspaceMembership.findIndex((m) => m.userId === DUENA), 1);
    expect(await resolverSeguimiento("s1", "DESCARTAR", { userId: DUENA }, deps())).toEqual({ ok: false, texto: TEXTOS_SEGUIMIENTO.noEsTuya });
    expect(fila()).toMatchObject({ estado: "PENDIENTE" });
    sinEnvios();
  });

  it("el respaldo de «Mi día» puede con lo vencido, y no con lo que todavía está en plazo", async () => {
    consulta();
    chat(2);
    B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, encendido: true, respaldoUserId: OTRA, agentesEncendido: true });
    seguimiento();
    expect(await resolverSeguimiento("s1", "APROBAR", { userId: OTRA }, deps())).toEqual({ ok: false, texto: TEXTOS_SEGUIMIENTO.noEsTuya });
    sinEnvios();
    fila().venceEn = new Date(AHORA.getTime() - HORA);
    expect(await resolverSeguimiento("s1", "APROBAR", { userId: OTRA }, deps())).toEqual({ ok: true, texto: TEXTOS_SEGUIMIENTO.enviado });
    expect(fila()).toMatchObject({ estado: "ENVIADA", resueltaPor: OTRA });
  });

  it("el dueño del espacio y Daniel desde su Telegram sí pueden", async () => {
    consulta();
    seguimiento();
    chat(2);
    expect(await resolverSeguimiento("s1", "APROBAR", { userId: DUENO }, deps())).toMatchObject({ ok: true });
    B.datos.fotofficeSeguimiento[0]!.estado = "PENDIENTE";
    expect(await resolverSeguimiento("s1", "APROBAR", { userId: null }, deps())).toMatchObject({ ok: true });
  });

  it("dos aprobaciones a la vez mandan un solo mensaje", async () => {
    consulta();
    seguimiento();
    chat(2);
    const [a, b] = await Promise.all([
      resolverSeguimiento("s1", "APROBAR", { userId: DUENA }, deps()),
      resolverSeguimiento("s1", "APROBAR", { userId: DUENA }, deps()),
    ]);
    expect(enviarTexto).toHaveBeenCalledTimes(1);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
  });

  it("ya resuelta o inexistente", async () => {
    expect(await resolverSeguimiento("nada", "APROBAR", { userId: DUENA }, deps())).toEqual({ ok: false, texto: TEXTOS_SEGUIMIENTO.noExiste });
    consulta();
    seguimiento({ estado: "ENVIADA" });
    expect(await resolverSeguimiento("s1", "APROBAR", { userId: DUENA }, deps())).toEqual({ ok: false, texto: TEXTO_YA_RESUELTA });
  });
});

/** El circuito de venta con una etapa y un motivo de pérdida; con `recorrido`, la consulta ya enganchada. */
function circuito(recorrido: boolean) {
  B.agregar("fotofficeCircuit", { id: "circ", workspaceId: WS, name: "Ventas", kind: "VENTA" });
  B.agregar("fotofficeStage", { id: "e1", circuitId: "circ", name: "Presupuesto enviado", order: 1 });
  B.agregar("fotofficeLossReason", { id: "mot1", workspaceId: WS, name: "Eligió otro estudio" });
  if (recorrido) B.agregar("fotofficeJourney", { id: "j1", workspaceId: WS, subjectType: "CAPTACION", subjectId: "l1", kind: "VENTA", circuitId: "circ", stageId: "e1" });
}

describe("resolverSeguimiento: consulta sin dueña", () => {
  /** La consulta sin dueña y la propuesta a nombre de la responsable del agente (Cami). */
  function sinDuena(d: Record<string, unknown> = {}) {
    consulta();
    B.datos.fotofficeConsulta[0]!.vendedoraUserId = null;
    B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, encendido: true, encendidoDesde: dia("2026-12-20"), respaldoUserId: DUENO, agentesEncendido: true });
    B.agregar("fotofficeAgenteResponsable", { id: "r-seg", workspaceId: WS, agente: "SEGUIMIENTO", userId: OTRA, plazoHoras: null });
    seguimiento({ duenaUserId: OTRA, ...d });
  }

  it("la responsable aprueba: sale la plantilla con el nombre del cliente, la consulta sigue sin dueña y el chat sigue disponible", async () => {
    sinDuena({ texto: "" });
    chat(30, { motivoPase: "EVENTO" });
    expect(await resolverSeguimiento("s1", "APROBAR", { userId: OTRA }, deps())).toEqual({ ok: true, texto: TEXTOS_SEGUIMIENTO.enviadoPlantilla });
    expect(enviarPlantillaFalsa.mock.calls[0]![2]).toMatchObject({ nombre: "seguimiento_cotizacion", cuerpo: ["Laura", "tus 15"] });
    expect(fila()).toMatchObject({ estado: "ENVIADA", via: "PLANTILLA", resueltaPor: OTRA });
    expect(B.datos.fotofficeConsulta[0]!.vendedoraUserId).toBeNull();
    // El bot no se pausa: el chat sigue en Disponibles para quien lo quiera tomar.
    expect(B.datos.fotofficeWaChat[0]).toMatchObject({ estado: "BOT", motivoPase: "EVENTO" });
    expect(B.datos.fotofficeWaChat[0]!.asignadoUserId ?? null).toBeNull();
    expect(B.datos.fotofficeWaChat[0]!.botPausadoHasta ?? null).toBeNull();
    expect(B.datos.fotofficeWaMensaje.filter((m) => m.direccion === "SISTEMA").map((m) => m.texto)).toEqual([TEXTOS_SEGUIMIENTO.notaSinDuena("Cami")]);
  });

  it("otra vendedora que no es la responsable no puede; el dueño del espacio sí", async () => {
    sinDuena();
    chat(2);
    expect(await resolverSeguimiento("s1", "APROBAR", { userId: DUENA }, deps())).toEqual({ ok: false, texto: TEXTOS_SEGUIMIENTO.noEsTuya });
    sinEnvios();
    expect(await resolverSeguimiento("s1", "APROBAR", { userId: DUENO }, deps())).toMatchObject({ ok: true });
  });

  it.each(["APROBAR", "DESCARTAR"] as const)("si alguien ya la tomó (%s): ya no hace falta y no sale nada", async (accion) => {
    sinDuena();
    chat(2);
    B.datos.fotofficeConsulta[0]!.vendedoraUserId = DUENA;
    expect(await resolverSeguimiento("s1", accion, { userId: OTRA }, deps())).toEqual({ ok: false, texto: TEXTOS_SEGUIMIENTO.yaTomada });
    expect(fila()).toMatchObject({ estado: "YA_NO_HACE_FALTA" });
    sinEnvios();
  });

  it("paso 3 con una venta tomada en la Bandeja: posponer o marcar perdida ya no hace falta", async () => {
    sinDuena({ paso: 3, texto: "" });
    chat(2, { estado: "HUMANO", asignadoUserId: DUENA, vendedorUserId: DUENA, tomadoEn: AHORA });
    expect(await resolverSeguimiento("s1", "PERDIDA", { userId: OTRA, motivoId: "m1" }, deps())).toEqual({ ok: false, texto: TEXTOS_SEGUIMIENTO.yaTomada });
    expect(fila()).toMatchObject({ estado: "YA_NO_HACE_FALTA" });
    expect(B.datos.serviceSalesLead[0]).toMatchObject({ status: "QUOTED" });
  });
});

describe("resolverSeguimiento: paso 3, descartar", () => {
  it("posponer el paso 3", async () => {
    consulta();
    seguimiento({ paso: 3, texto: "" });
    expect(await resolverSeguimiento("s1", "POSPONER", { userId: DUENA }, deps())).toEqual({ ok: true, texto: TEXTOS_SEGUIMIENTO.pospuesto });
    expect(fila()).toMatchObject({ estado: "POSPUESTA", resueltaPor: DUENA, resueltaEn: AHORA });
  });

  it("marcar perdida sin motivo: lo pide", async () => {
    consulta();
    seguimiento({ paso: 3, texto: "" });
    expect(await resolverSeguimiento("s1", "PERDIDA", { userId: DUENA }, deps())).toEqual({ ok: false, texto: TEXTOS_SEGUIMIENTO.faltaMotivo });
    expect(fila()).toMatchObject({ estado: "PENDIENTE" });
  });

  it("marcar perdida con motivo: cierra el recorrido de venta con ese motivo y la consulta queda perdida", async () => {
    consulta();
    seguimiento({ paso: 3, texto: "" });
    circuito(true);
    const r = await resolverSeguimiento("s1", "PERDIDA", { userId: DUENA, motivoId: "mot1" }, deps());
    expect(r).toEqual({ ok: true, texto: TEXTOS_SEGUIMIENTO.perdida });
    expect(B.datos.fotofficeJourney[0]).toMatchObject({ outcome: "PERDIDA", lossReasonId: "mot1", stageId: null });
    expect(B.datos.fotofficeJourney[0]!.closedAt).toBeInstanceOf(Date);
    expect(B.datos.serviceSalesLead[0]).toMatchObject({ status: "LOST" });
    expect(fila()).toMatchObject({ estado: "PERDIDA", resueltaPor: DUENA });
  });

  it("perdida con la consulta ya cerrada (ganada): ya no hace falta y no se toca el recorrido", async () => {
    consulta({ status: "WON" });
    seguimiento({ paso: 3, texto: "" });
    circuito(false);
    const enganchar = vi.fn(async () => undefined);
    const r = await resolverSeguimiento("s1", "PERDIDA", { userId: DUENA, motivoId: "mot1" }, deps({ enganchar }));
    expect(r).toEqual({ ok: true, texto: TEXTOS_SEGUIMIENTO.yaNoAbierta });
    expect(fila()).toMatchObject({ estado: "YA_NO_HACE_FALTA" });
    expect(B.datos.serviceSalesLead[0]).toMatchObject({ status: "WON" });
    expect(enganchar).not.toHaveBeenCalled();
  });

  it("perdida sin recorrido abierto: engancha la consulta, cierra el recorrido nuevo y queda perdida", async () => {
    consulta();
    seguimiento({ paso: 3, texto: "" });
    circuito(false);
    const enganchar = vi.fn(async () => {
      B.agregar("fotofficeJourney", { id: "j2", workspaceId: WS, subjectType: "CAPTACION", subjectId: "l1", kind: "VENTA", circuitId: "circ", stageId: "e1" });
    });
    const r = await resolverSeguimiento("s1", "PERDIDA", { userId: DUENA, motivoId: "mot1" }, deps({ enganchar }));
    expect(r).toEqual({ ok: true, texto: TEXTOS_SEGUIMIENTO.perdida });
    expect(enganchar).toHaveBeenCalledWith(WS);
    expect(B.datos.fotofficeJourney[0]).toMatchObject({ id: "j2", outcome: "PERDIDA", lossReasonId: "mot1" });
    expect(B.datos.serviceSalesLead[0]).toMatchObject({ status: "LOST" });
    expect(fila()).toMatchObject({ estado: "PERDIDA" });
  });

  it("perdida sin recorrido ni aun enganchando: la fila vuelve a pendiente con un error entendible", async () => {
    consulta();
    seguimiento({ paso: 3, texto: "" });
    circuito(false);
    const r = await resolverSeguimiento("s1", "PERDIDA", { userId: DUENA, motivoId: "mot1" }, deps({ enganchar: async () => undefined }));
    expect(r).toEqual({ ok: false, texto: TEXTOS_SEGUIMIENTO.noSeCerro });
    expect(fila()).toMatchObject({ estado: "PENDIENTE", resueltaEn: null, resueltaPor: null });
    expect(B.datos.serviceSalesLead[0]).toMatchObject({ status: "QUOTED" });
  });

  it("perdida y posponer sólo en el paso 3", async () => {
    consulta();
    seguimiento();
    expect((await resolverSeguimiento("s1", "POSPONER", { userId: DUENA }, deps())).ok).toBe(false);
    expect((await resolverSeguimiento("s1", "PERDIDA", { userId: DUENA, motivoId: "mot1" }, deps())).ok).toBe(false);
    expect(fila()).toMatchObject({ estado: "PENDIENTE" });
  });

  it("descartar", async () => {
    consulta();
    seguimiento();
    chat(2, { estado: "HUMANO", asignadoUserId: DUENA, liberarSiSinRespuestaEn: new Date(AHORA.getTime() + 20 * HORA) });
    expect(await resolverSeguimiento("s1", "DESCARTAR", { userId: DUENA }, deps())).toEqual({ ok: true, texto: TEXTOS_SEGUIMIENTO.descartado });
    expect(fila()).toMatchObject({ estado: "DESCARTADA", resueltaPor: DUENA });
    expect(B.datos.fotofficeWaChat[0]).toMatchObject({ liberarSiSinRespuestaEn: null });
    sinEnvios();
  });
});

describe("resolverSeguimiento: corregir", () => {
  it("con la plantilla (ventana cerrada) no se corrige", async () => {
    consulta();
    seguimiento({ texto: "" });
    chat(30);
    expect(await resolverSeguimiento("s1", "CORREGIR", { userId: DUENA, pedido: "más corto" }, deps())).toEqual({ ok: false, texto: TEXTOS_SEGUIMIENTO.noSeCorrige });
    expect(redactar).not.toHaveBeenCalled();
  });

  it("con 5 correcciones: el tope", async () => {
    consulta();
    seguimiento({ correcciones: MAX_CORRECCIONES_SEGUIMIENTO });
    chat(2);
    expect(MAX_CORRECCIONES_SEGUIMIENTO).toBe(5);
    expect(await resolverSeguimiento("s1", "CORREGIR", { userId: DUENA, pedido: "más corto" }, deps())).toEqual({ ok: false, texto: TEXTOS_SEGUIMIENTO.tope });
  });

  it("sin pedido: lo pide", async () => {
    consulta();
    seguimiento();
    chat(2);
    expect(await resolverSeguimiento("s1", "CORREGIR", { userId: DUENA, pedido: "  " }, deps())).toEqual({ ok: false, texto: TEXTOS_SEGUIMIENTO.faltaPedido });
  });

  it("corregir: Claude reescribe y la versión nueva va a la dueña, sin los botones de la vieja", async () => {
    consulta();
    seguimiento();
    chat(2);
    const r = await resolverSeguimiento("s1", "CORREGIR", { userId: DUENA, pedido: "más corto" }, deps());
    expect(r).toEqual({ ok: true, texto: TEXTOS_SEGUIMIENTO.corregido });
    expect(redactar.mock.calls[0]![0]).toMatchObject({ anterior: { texto: TEXTO_CLAUDE, pedido: "más corto" } });
    expect(fila()).toMatchObject({ texto: TEXTO_NUEVO, correcciones: 1, correccionesPedidas: ["más corto"], estado: "PENDIENTE" });
    expect(api.llamadas.map((l) => l.metodo)).toEqual(["editMessageReplyMarkup", "sendMessage"]);
    const nuevo = api.llamadas[1]!.cuerpo;
    expect(nuevo.chat_id).toBe("9950");
    expect(String(nuevo.text)).toContain(TEXTO_NUEVO);
    expect(String(nuevo.text)).toContain("versión 2");
    sinEnvios();
  });
});
