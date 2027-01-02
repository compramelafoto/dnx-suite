import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
// Trae el SDK de Claude, que no está instalado acá: las pruebas pasan un redactor falso.
vi.mock("@repo/dnx-bot", () => ({ Anthropic: class {} }));

const { prepararCobranzas, contextoDeCobranza, avisosDeCobranzas, COBRANZAS_POR_CORRIDA, plantillasAprobadas } = await import("./preparar");
const { escribirCanal, CLAVE_CANAL_AGENTES } = await import("../canal-reglas");
const { waIdDe } = await import("../../bandeja/telefono");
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

function botApi() {
  const llamadas: { metodo: string; cuerpo: Record<string, unknown> }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    llamadas.push({ metodo: String(url).split("/").pop()!, cuerpo: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 71 + llamadas.length } }), { status: 200 });
  }) as typeof fetch;
  return { f, llamadas };
}

let api = botApi();
let redactar = vi.fn<RedactarCobranza>(async () => ({ ok: true, texto: TEXTO_CLAUDE }));
const deps = (extra: { plantillasAprobadas?: boolean } = {}) => ({ redactar, telegram: { fetch: api.f }, ...extra });

/** Un pedido con sus cuotas (por omisión, una de $150.000 del 24/12) y su trabajo. */
function pedido(
  id: string,
  d: { cuotas?: { id: string; dueDate: string; monto: number }[]; status?: string; clientId?: string; items?: unknown[]; trabajo?: string | null; eventLabel?: string; eventDate?: string | null } = {},
) {
  B.agregar("fotofficePedido", {
    id, workspaceId: WS, number: `N${id}`, clientId: d.clientId ?? "cl1", status: d.status ?? "CONFIRMADO",
    items: d.items ?? [], totals: {}, totalArs: "0", eventDate: d.eventDate === null ? null : dia(d.eventDate ?? "2026-11-14"), eventLabel: d.eventLabel ?? null, createdAt: ar("2026-10-01T10:00:00"),
  });
  const cuotas = d.cuotas ?? [{ id: `q-${id}`, dueDate: "2026-12-24", monto: 150000 }];
  cuotas.forEach((c, i) => {
    B.agregar("fotofficePedidoCuota", {
      id: c.id, workspaceId: WS, pedidoId: id, position: i + 1, dueDate: dia(c.dueDate), amountArs: c.monto.toFixed(2), suggestedMethod: null,
    });
  });
  if (d.trabajo !== null) {
    B.agregar("fotofficeProyecto", {
      id: `pr-${id}`, workspaceId: WS, number: `P${id}`, name: d.trabajo ?? "XV de Lola", clientId: d.clientId ?? "cl1",
      pedidoId: id, pedidoItemIndex: 0, createdAt: ar("2026-10-01T10:00:00"),
    });
  }
}

/** Un cobro imputado a una cuota. */
function pagar(cuotaId: string, monto: number) {
  const cobroId = `co-${cuotaId}-${monto}`;
  const cuota = B.datos.fotofficePedidoCuota.find((c) => c.id === cuotaId)!;
  B.agregar("fotofficeCobro", { id: cobroId, workspaceId: WS, pedidoId: cuota.pedidoId, amountArs: monto.toFixed(2), voidedAt: null });
  B.agregar("fotofficeCobroImputacion", { id: `im-${cobroId}`, workspaceId: WS, cobroId, cuotaId, amountArs: monto.toFixed(2) });
}

/** El chat de WhatsApp de Ana, con su último mensaje hace `horas`. */
function chat(horas: number) {
  B.agregar("fotofficeWaChat", {
    id: "ch1", workspaceId: WS, canal: "WHATSAPP", waId: WA, clientId: "cl1", ultimoEntranteEn: new Date(AHORA.getTime() - horas * HORA), ultimoMensajeEn: AHORA,
  });
}

/** Una fila de cobranza ya guardada. */
function cobranza(id: string, d: Record<string, unknown>) {
  B.agregar("fotofficeCobranza", {
    id, workspaceId: WS, pedidoId: "pe1", cuotaIds: ["q-pe1"], montoArs: "150000.00", vencimientoBase: dia("2026-12-24"), paso: 1,
    venceEn: new Date(AHORA.getTime() + 48 * HORA), creadaEn: AHORA, ...d,
  });
}

beforeEach(() => {
  B.vaciar();
  api = botApi();
  redactar = vi.fn<RedactarCobranza>(async () => ({ ok: true, texto: TEXTO_CLAUDE }));
  vi.stubEnv("FOTOFFICE_PERIODISTA_WORKSPACE_ID", WS);
  vi.stubEnv("TELEGRAM_AGENTES_BOT_TOKEN", TOKEN);
  vi.stubEnv("FOTOFFICE_COBRANZA_PLANTILLAS", "");
  B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, encendido: true, encendidoDesde: dia("2026-12-20"), respaldoUserId: 2, agentesEncendido: true });
  B.agregar("workspaceMembership", { id: "m20", workspaceId: WS, userId: CAMI });
  B.agregar("fotofficeAgenteResponsable", { workspaceId: WS, agente: "COBRANZAS", userId: CAMI, plazoHoras: null });
  B.agregar("fotofficeTelegramPersona", { workspaceId: WS, userId: CAMI, chatId: "901" });
  B.agregar("systemSettings", {
    key: CLAVE_CANAL_AGENTES,
    value: escribirCanal({ botId: "1", botUsername: "bot", chatId: "555", chatNombre: null, linkedAt: null, webhookSecretHash: "a".repeat(64), linkCode: null, linkCodeExpiresAt: null }),
  });
  B.agregar("fotofficeWaConexion", { workspaceId: WS, modo: "REAL", phoneNumberId: "111" });
  B.agregar("fotofficeCobroAjustes", { workspaceId: WS, alias: "dnx.estudio", cbuCvu: "0000003100010000000001", titular: "Daniel Cuart" });
  B.agregar("fotofficeWorkspaceBranding", { workspaceId: WS, publicSlug: "dnx", commercialName: "DNX Estudio" });
  B.agregar("workspace", { id: WS, name: "Espacio DNX" });
  B.agregar("client", { id: "cl1", workspaceId: WS, firstName: "Ana", lastName: "Pérez\n", businessName: null, phone: TELEFONO });
});
afterEach(() => vi.unstubAllEnvs());

const filas = () => B.datos.fotofficeCobranza;

describe("prepararCobranzas", () => {
  it("cuota del 24/12 de $150.000 sin pagos y chat abierto: un recordatorio paso 1 redactado por Claude, a Telegram de Cami", async () => {
    pedido("pe1");
    chat(2);
    expect(COBRANZAS_POR_CORRIDA).toBe(10);
    expect(await prepararCobranzas(WS, AHORA, deps())).toEqual({ preparados: 1, fallidos: 0, avisos: 0 });

    expect(filas()).toHaveLength(1);
    const f = filas()[0]!;
    expect(f).toMatchObject({ workspaceId: WS, pedidoId: "pe1", paso: 1, estado: "PENDIENTE", texto: TEXTO_CLAUDE, cuotaIds: ["q-pe1"], vencimientoBase: dia("2026-12-24") });
    expect(Number(f.montoArs)).toBe(150000);
    expect((f.venceEn as Date).getTime()).toBe((f.creadaEn as Date).getTime() + 48 * HORA);

    expect(redactar.mock.calls[0]![0]).toMatchObject({
      estudio: "DNX Estudio",
      datos: { paso: 1, nombre: "Ana Pérez", trabajo: "XV de Lola", fechaEvento: "2026-11-14", cuotasPagadas: 0, cuotasTotales: 1, diasDeAtraso: 3 },
    });

    expect(api.llamadas.map((l) => l.metodo)).toEqual(["sendMessage"]);
    const envio = api.llamadas[0]!.cuerpo;
    expect(envio.chat_id).toBe("901");
    expect(String(envio.text)).toContain(TEXTO_CLAUDE);
    expect(String(envio.text)).toContain("Monto a transferir: $150.000");
    expect(JSON.stringify(envio.reply_markup)).toContain(`co:a:${f.id}`);
    expect(B.datos.fotofficeAgenteMensaje).toEqual([expect.objectContaining({ agente: "COBRANZAS", refId: f.id, chatId: "901", tipo: "PROPUESTA" })]);
  });

  it("con los agentes apagados no hace nada", async () => {
    B.datos.fotofficeMiDiaAjustes[0]!.agentesEncendido = false;
    pedido("pe1");
    chat(2);
    expect(await prepararCobranzas(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0, avisos: 0 });
    expect(filas()).toHaveLength(0);
  });

  it("sin responsable de Cobranzas no hace nada", async () => {
    B.datos.fotofficeAgenteResponsable[0]!.userId = null;
    pedido("pe1");
    chat(2);
    expect(await prepararCobranzas(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0, avisos: 0 });
    expect(filas()).toHaveLength(0);
  });

  it("sin alias ni CBU/CVU no propone nada", async () => {
    Object.assign(B.datos.fotofficeCobroAjustes[0]!, { alias: null, cbuCvu: null });
    pedido("pe1");
    chat(2);
    expect(await prepararCobranzas(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0, avisos: 0 });
    expect(filas()).toHaveLength(0);
  });

  it("con WhatsApp simulado no propone nada", async () => {
    B.datos.fotofficeWaConexion[0]!.modo = "SIMULADO";
    pedido("pe1");
    chat(2);
    expect(await prepararCobranzas(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0, avisos: 0 });
    expect(filas()).toHaveLength(0);
  });

  it("sin chat: sin plantillas aprobadas no propone; con plantillas, la fila queda sin texto y Claude no escribe", async () => {
    pedido("pe1");
    expect(await prepararCobranzas(WS, AHORA, deps({ plantillasAprobadas: false }))).toEqual({ preparados: 0, fallidos: 0, avisos: 0 });
    expect(filas()).toHaveLength(0);

    expect(await prepararCobranzas(WS, AHORA, deps({ plantillasAprobadas: true }))).toEqual({ preparados: 1, fallidos: 0, avisos: 0 });
    expect(filas()).toHaveLength(1);
    expect(filas()[0]).toMatchObject({ texto: "", paso: 1, estado: "PENDIENTE" });
    expect(redactar).not.toHaveBeenCalled();
    const texto = String(api.llamadas[0]!.cuerpo.text);
    expect(texto).toContain("Plantilla de Meta «recordatorio_cuota»");
    expect(texto).toContain("$150.000");
    expect(texto).toContain("no se puede corregir");
  });

  it("sin teléfono: igual se propone sin esperar a Meta, Claude lo escribe y Telegram lo muestra para copiar", async () => {
    pedido("pe1");
    B.datos.client[0]!.phone = null;
    expect(await prepararCobranzas(WS, AHORA, deps({ plantillasAprobadas: false }))).toEqual({ preparados: 1, fallidos: 0, avisos: 0 });
    expect(redactar).toHaveBeenCalledTimes(1);
    expect(filas()[0]).toMatchObject({ texto: TEXTO_CLAUDE, paso: 1, estado: "PENDIENTE" });
    const envio = api.llamadas[0]!.cuerpo;
    const texto = String(envio.text);
    expect(texto).toContain(TEXTO_CLAUDE);
    expect(texto).toContain("Monto a transferir: $150.000");
    expect(texto).not.toContain("Plantilla de Meta");
    expect(texto).toContain("No tiene teléfono cargado: copiá el mensaje y mandalo por otro lado.");
    expect(texto).not.toContain("texto fijo aprobado por Meta");
    expect(JSON.stringify(envio.reply_markup)).not.toContain("Aprobar y enviar");
    expect(JSON.stringify(envio.reply_markup)).toContain(`co:a:${filas()[0]!.id}`);
  });

  it("a las 3 de la mañana no arma propuestas nuevas, pero cierra las que se pagaron", async () => {
    const madrugada = ar("2026-12-27T03:00:00");
    pedido("pe1");
    pedido("pe2", { cuotas: [{ id: "q-pe2", dueDate: "2026-12-20", monto: 1000 }] });
    chat(2);
    cobranza("c1", { estado: "PENDIENTE", texto: TEXTO_CLAUDE, creadaEn: ar("2026-12-26T10:00:00") });
    pagar("q-pe1", 150000);
    expect(await prepararCobranzas(WS, madrugada, deps({ plantillasAprobadas: true }))).toEqual({ preparados: 0, fallidos: 0, avisos: 0 });
    expect(filas()).toHaveLength(1);
    expect(filas()[0]).toMatchObject({ id: "c1", estado: "PAGADA" });
    expect(redactar).not.toHaveBeenCalled();
    expect(api.llamadas).toHaveLength(0);
    // A las 21 en punto ya es de noche; a las 8 en punto, ya se arma.
    expect(await prepararCobranzas(WS, ar("2026-12-27T21:00:00"), deps({ plantillasAprobadas: true }))).toMatchObject({ preparados: 0 });
    expect(await prepararCobranzas(WS, ar("2026-12-27T08:00:00"), deps({ plantillasAprobadas: true }))).toMatchObject({ preparados: 1 });
  });

  it("el tope de 10 es por día: con 7 armadas hoy, arma como mucho 3", async () => {
    vi.stubEnv("FOTOFFICE_COBRANZA_PLANTILLAS", "1");
    for (let i = 0; i < 7; i++) {
      cobranza(`hoy${i}`, { pedidoId: `viejo${i}`, estado: "ENVIADA", creadaEn: ar(`2026-12-27T0${i}:30:00`) });
    }
    // Una de ayer no cuenta.
    cobranza("ayer", { pedidoId: "viejo-ayer", estado: "ENVIADA", creadaEn: ar("2026-12-26T23:30:00") });
    for (let i = 0; i < 6; i++) {
      const d = String(10 + i).padStart(2, "0");
      pedido(`p${d}`, { cuotas: [{ id: `q${d}`, dueDate: `2026-12-${d}`, monto: 1000 }] });
    }
    expect(await prepararCobranzas(WS, AHORA, deps())).toEqual({ preparados: 3, fallidos: 0, avisos: 0 });
    // Ya llegó a 10 hoy: otra corrida no arma más.
    expect(await prepararCobranzas(WS, new Date(AHORA.getTime() + HORA), deps())).toEqual({ preparados: 0, fallidos: 0, avisos: 0 });
  });

  it("con el chat de hace más de 24 h la ventana está cerrada", async () => {
    pedido("pe1");
    chat(30);
    expect(await prepararCobranzas(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0, avisos: 0 });
    expect(filas()).toHaveLength(0);
  });

  it("las plantillas se dan por aprobadas con FOTOFFICE_COBRANZA_PLANTILLAS=1", async () => {
    expect(plantillasAprobadas()).toBe(false);
    vi.stubEnv("FOTOFFICE_COBRANZA_PLANTILLAS", "1");
    expect(plantillasAprobadas()).toBe(true);
    pedido("pe1");
    expect(await prepararCobranzas(WS, AHORA, deps())).toEqual({ preparados: 1, fallidos: 0, avisos: 0 });
  });

  it("dos corridas seguidas dejan una sola fila", async () => {
    pedido("pe1");
    chat(2);
    await prepararCobranzas(WS, AHORA, deps());
    expect(await prepararCobranzas(WS, new Date(AHORA.getTime() + 15 * 60_000), deps())).toEqual({ preparados: 0, fallidos: 0, avisos: 0 });
    expect(filas()).toHaveLength(1);
    expect(redactar).toHaveBeenCalledOnce();
  });

  it("si Claude falla no se guarda nada", async () => {
    pedido("pe1");
    chat(2);
    redactar.mockResolvedValueOnce({ ok: false, motivo: "la API de Claude respondió 500" });
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await prepararCobranzas(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 1, avisos: 0 });
    log.mockRestore();
    expect(filas()).toHaveLength(0);
    expect(api.llamadas).toHaveLength(0);
  });

  it("un pendiente creado hace 7 días queda VENCIDO", async () => {
    pedido("pe1");
    cobranza("vieja", { creadaEn: new Date(AHORA.getTime() - 7 * 24 * HORA) });
    await prepararCobranzas(WS, AHORA, deps());
    expect(filas().find((f) => f.id === "vieja")).toMatchObject({ estado: "VENCIDA", resueltaEn: AHORA });
  });

  it("un pendiente cuya cuota se pagó queda PAGADO", async () => {
    pedido("pe1");
    chat(2);
    cobranza("c1", {});
    pagar("q-pe1", 150000);
    expect(await prepararCobranzas(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0, avisos: 0 });
    expect(filas()).toHaveLength(1);
    expect(filas()[0]).toMatchObject({ estado: "PAGADA", resueltaEn: AHORA });
  });

  it("si se paga la cuota más vieja y quedan otras, el pendiente viejo se cierra y queda uno solo pendiente", async () => {
    pedido("pe1", { cuotas: [{ id: "q1", dueDate: "2026-12-10", monto: 100000 }, { id: "q2", dueDate: "2026-12-20", monto: 50000 }] });
    chat(2);
    cobranza("vieja", { cuotaIds: ["q1", "q2"], vencimientoBase: dia("2026-12-10"), montoArs: "150000.00" });
    pagar("q1", 100000);
    expect(await prepararCobranzas(WS, AHORA, deps())).toEqual({ preparados: 1, fallidos: 0, avisos: 0 });
    // No todas sus cuotas quedaron pagas: VENCIDA.
    expect(filas().find((f) => f.id === "vieja")).toMatchObject({ estado: "VENCIDA", resueltaEn: AHORA });
    const pendientes = filas().filter((f) => f.estado === "PENDIENTE");
    expect(pendientes).toHaveLength(1);
    expect(pendientes[0]).toMatchObject({ paso: 1, cuotaIds: ["q2"], vencimientoBase: dia("2026-12-20") });
    expect(Number(pendientes[0]!.montoArs)).toBe(50000);
  });

  it("una cuota de un cargo extra no se reclama", async () => {
    pedido("pe1", { items: [{ id: "cargo-q-pe1", nombre: "Recargo", cantidad: 1, precioUnitario: 150000 }] });
    chat(2);
    expect(await prepararCobranzas(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0, avisos: 0 });
    expect(filas()).toHaveLength(0);
  });

  it("un pedido por WhatsApp o de mostrador sin fecha de retiro se paga al retirar: no se reclama", async () => {
    for (const eventLabel of ["Pedido por WhatsApp", "Entrega"]) {
      pedido(`pe-${eventLabel.length}`, { cuotas: [{ id: `q-${eventLabel.length}`, dueDate: "2026-12-10", monto: 6000 }], status: "EN_CURSO", eventLabel, eventDate: null });
    }
    chat(2);
    expect(await prepararCobranzas(WS, AHORA, deps())).toMatchObject({ preparados: 0 });
    expect(filas()).toEqual([]);
  });

  it("un pedido de mostrador se reclama recién a los días de espera de la fecha de entrega", async () => {
    pedido("pe1", { cuotas: [{ id: "q-pe1", dueDate: "2026-12-10", monto: 18000 }], status: "EN_CURSO", eventLabel: "Entrega", eventDate: "2026-12-26" });
    chat(2);
    expect(await prepararCobranzas(WS, AHORA, deps())).toMatchObject({ preparados: 0 });
  });

  it("un pedido de mostrador listo hace días y sin pagar el saldo sí se reclama", async () => {
    pedido("pe1", { cuotas: [{ id: "q-pe1", dueDate: "2026-12-10", monto: 18000 }], status: "EN_CURSO", eventLabel: "Entrega", eventDate: "2026-12-20" });
    chat(2);
    expect(await prepararCobranzas(WS, AHORA, deps())).toMatchObject({ preparados: 1 });
  });

  it("un pedido CANCELADO no se reclama", async () => {
    pedido("pe1", { status: "CANCELADO" });
    chat(2);
    expect(await prepararCobranzas(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0, avisos: 0 });
    expect(filas()).toHaveLength(0);
  });

  it("paso 3: no lo escribe Claude, queda sin texto y Telegram muestra el teléfono para llamar", async () => {
    pedido("pe1");
    cobranza("p1", { paso: 1, estado: "ENVIADA", resueltaEn: ar("2026-12-12T10:00:00"), creadaEn: ar("2026-12-11T10:00:00") });
    cobranza("p2", { paso: 2, estado: "ENVIADA", resueltaEn: ar("2026-12-19T10:00:00"), creadaEn: ar("2026-12-19T09:00:00") });
    expect(await prepararCobranzas(WS, AHORA, deps())).toEqual({ preparados: 1, fallidos: 0, avisos: 0 });
    expect(filas().find((f) => f.paso === 3)).toMatchObject({ texto: "", estado: "PENDIENTE" });
    expect(redactar).not.toHaveBeenCalled();
    const texto = String(api.llamadas[0]!.cuerpo.text);
    expect(texto).toContain("toca llamar");
    expect(texto).toContain(`Teléfono: ${TELEFONO}`);
    expect(JSON.stringify(api.llamadas[0]!.cuerpo.reply_markup)).toContain("Ya llamé");
  });

  it("paso 3 enviado el 20/12 y la deuda sigue: avisa a Daniel una sola vez", async () => {
    pedido("pe1");
    cobranza("p3", { paso: 3, estado: "ENVIADA", resueltaEn: ar("2026-12-20T10:00:00"), creadaEn: ar("2026-12-19T10:00:00") });
    expect(await prepararCobranzas(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0, avisos: 1 });
    expect(filas().find((f) => f.id === "p3")!.avisoDaniel).toEqual(AHORA);
    expect(api.llamadas).toHaveLength(1);
    expect(api.llamadas[0]!.cuerpo.chat_id).toBe("555");
    expect(String(api.llamadas[0]!.cuerpo.text)).toBe(
      "⚠️ Ana Pérez sigue debiendo $150.000 del pedido N° Npe1 después del llamado. Conviene que hables vos.",
    );

    expect(await prepararCobranzas(WS, new Date(AHORA.getTime() + HORA), deps())).toEqual({ preparados: 0, fallidos: 0, avisos: 0 });
    expect(api.llamadas).toHaveLength(1);
    expect(filas()).toHaveLength(1);
  });

  it("sin el Telegram de Daniel el aviso igual queda marcado", async () => {
    B.datos.systemSettings.length = 0;
    pedido("pe1");
    cobranza("p3", { paso: 3, estado: "ENVIADA", resueltaEn: ar("2026-12-20T10:00:00"), creadaEn: ar("2026-12-19T10:00:00") });
    expect(await prepararCobranzas(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0, avisos: 1 });
    expect(filas()[0]!.avisoDaniel).toEqual(AHORA);
    expect(api.llamadas).toHaveLength(0);
  });

  it("si choca con una fila PAGADA de la misma clave (un cobro que se anuló), la reutiliza", async () => {
    pedido("pe1");
    chat(2);
    cobranza("pagada", {
      estado: "PAGADA", texto: "viejo", correcciones: 2, correccionesPedidas: ["más corto"], error: "x", via: "TEXTO",
      resueltaEn: ar("2026-12-26T12:00:00"), resueltaPor: 9, creadaEn: ar("2026-12-26T11:00:00"), cuotaIds: ["otra"], montoArs: "1.00",
    });
    expect(await prepararCobranzas(WS, AHORA, deps())).toEqual({ preparados: 1, fallidos: 0, avisos: 0 });
    expect(filas()).toHaveLength(1);
    const f = filas()[0]!;
    expect(f).toMatchObject({
      id: "pagada", estado: "PENDIENTE", texto: TEXTO_CLAUDE, correcciones: 0, correccionesPedidas: [], error: null, via: null,
      resueltaEn: null, resueltaPor: null, creadaEn: AHORA, cuotaIds: ["q-pe1"],
    });
    expect(Number(f.montoArs)).toBe(150000);
    expect((f.venceEn as Date).getTime()).toBe(AHORA.getTime() + 48 * HORA);
    expect(JSON.stringify(api.llamadas[0]!.cuerpo.reply_markup)).toContain("co:a:pagada");
  });

  it("si otra corrida guardó la misma propuesta mientras Claude escribía (y no está PAGADA), no la toca", async () => {
    pedido("pe1");
    chat(2);
    redactar.mockImplementationOnce(async () => {
      cobranza("otra", { estado: "ENVIADA", texto: "ya salió", resueltaEn: AHORA });
      return { ok: true, texto: TEXTO_CLAUDE };
    });
    expect(await prepararCobranzas(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0, avisos: 0 });
    expect(filas()).toHaveLength(1);
    expect(filas()[0]).toMatchObject({ id: "otra", estado: "ENVIADA", texto: "ya salió" });
    expect(api.llamadas).toHaveLength(0);
  });

  it("12 pedidos candidatos: arma 10, los de vencimiento más viejo", async () => {
    vi.stubEnv("FOTOFFICE_COBRANZA_PLANTILLAS", "1");
    for (let i = 0; i < 12; i++) {
      const d = String(10 + i).padStart(2, "0");
      pedido(`p${d}`, { cuotas: [{ id: `q${d}`, dueDate: `2026-12-${d}`, monto: 1000 }] });
    }
    expect(await prepararCobranzas(WS, AHORA, deps())).toEqual({ preparados: 10, fallidos: 0, avisos: 0 });
    expect(filas().map((f) => (f.vencimientoBase as Date).toISOString().slice(0, 10)).sort()).toEqual(
      Array.from({ length: 10 }, (_, i) => `2026-12-${String(10 + i).padStart(2, "0")}`),
    );
  });

  it("en un espacio que no es el de los agentes, la propuesta queda sin Telegram", async () => {
    vi.stubEnv("FOTOFFICE_PERIODISTA_WORKSPACE_ID", "otro-espacio");
    pedido("pe1");
    chat(2);
    expect(await prepararCobranzas(WS, AHORA, deps())).toEqual({ preparados: 1, fallidos: 0, avisos: 0 });
    expect(api.llamadas).toHaveLength(0);
  });

  it("el trabajo: sin proyecto, el primer ítem; sin ítems, el número de pedido", async () => {
    vi.stubEnv("FOTOFFICE_COBRANZA_PLANTILLAS", "1");
    pedido("pa", { trabajo: null, items: [{ id: "i1", nombre: "Sesión\nde fotos", cantidad: 1, precioUnitario: 1000 }] });
    pedido("pb", { trabajo: null, cuotas: [{ id: "qb", dueDate: "2026-12-24", monto: 1000 }] });
    await prepararCobranzas(WS, AHORA, deps());
    const textos = api.llamadas.map((l) => String(l.cuerpo.text));
    expect(textos.some((t) => t.includes("Trabajo: Sesión de fotos"))).toBe(true);
    expect(textos.some((t) => t.includes("Trabajo: Pedido N° Npb"))).toBe(true);
  });
});

describe("prepararCobranzas: el plazo de la corrida", () => {
  it("con menos de 60 s no redacta ni guarda el reclamo sin texto", async () => {
    pedido("pe1");
    chat(2);
    const T = 1_000_000;
    expect(await prepararCobranzas(WS, AHORA, { ...deps(), limite: T + 59_000, claude: { ahora: () => T } })).toEqual({ preparados: 0, fallidos: 0, avisos: 0 });
    expect(redactar).not.toHaveBeenCalled();
    expect(filas()).toHaveLength(0);
  });
});

describe("avisosDeCobranzas", () => {
  const ESPERANDO = "Esperando que Meta apruebe las plantillas de cobranza";
  const SIN_DATOS = "Cargá los datos para transferir en Configuración → Presupuestos";

  it("todo en orden: sin avisos", async () => {
    pedido("pe1");
    chat(2);
    await prepararCobranzas(WS, AHORA, deps());
    expect(await avisosDeCobranzas(WS)).toEqual([]);
  });

  it("sin alias ni CBU/CVU avisa que faltan los datos para transferir", async () => {
    B.datos.fotofficeCobroAjustes[0]!.alias = null;
    B.datos.fotofficeCobroAjustes[0]!.cbuCvu = null;
    expect(await avisosDeCobranzas(WS)).toEqual([SIN_DATOS]);
  });

  it("sin plantillas aprobadas y con un pedido para reclamar sin propuesta (ventana cerrada), avisa que se espera a Meta", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: AHORA });
    try {
      pedido("pe1");
      await prepararCobranzas(WS, AHORA, deps());
      expect(filas()).toHaveLength(0);
      expect(await avisosDeCobranzas(WS)).toEqual([ESPERANDO]);
      // Con las plantillas aprobadas, nada que esperar.
      vi.stubEnv("FOTOFFICE_COBRANZA_PLANTILLAS", "1");
      expect(await avisosDeCobranzas(WS)).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("con la propuesta ya armada (o sin cuotas para reclamar) no avisa que se espera a Meta", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: AHORA });
    try {
      expect(await avisosDeCobranzas(WS)).toEqual([]);
      pedido("pe1");
      cobranza("c1", { estado: "PENDIENTE", texto: "" });
      expect(await avisosDeCobranzas(WS)).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("con los agentes apagados, nada", async () => {
    B.datos.fotofficeMiDiaAjustes[0]!.agentesEncendido = false;
    B.datos.fotofficeCobroAjustes[0]!.alias = null;
    B.datos.fotofficeCobroAjustes[0]!.cbuCvu = null;
    pedido("pe1");
    expect(await avisosDeCobranzas(WS)).toEqual([]);
  });
});

describe("contextoDeCobranza", () => {
  it("con la ventana abierta arma el texto a enviar con el bloque de transferencia", async () => {
    pedido("pe1", { cuotas: [{ id: "q0", dueDate: "2026-11-26", monto: 50000 }, { id: "q-pe1", dueDate: "2026-12-24", monto: 150000 }] });
    pagar("q0", 50000);
    chat(2);
    cobranza("c1", { texto: TEXTO_CLAUDE });
    const c = (await contextoDeCobranza("c1", AHORA))!;
    expect(c.fila).toMatchObject({ id: "c1", paso: 1, montoArs: 150000, cuotaIds: ["q-pe1"], vencimientoBase: "2026-12-24", texto: TEXTO_CLAUDE });
    expect(c.waId).toBe(WA);
    expect(c.ventanaAbierta).toBe(true);
    expect(c.transferencia).toMatchObject({ alias: "dnx.estudio" });
    expect(c.datos).toMatchObject({ paso: 1, nombre: "Ana Pérez", trabajo: "XV de Lola", telefono: TELEFONO, montoArs: 150000, diasDeAtraso: 3, via: "TEXTO" });
    expect(c.datos.contenido.startsWith(TEXTO_CLAUDE)).toBe(true);
    expect(c.datos.contenido).toContain("Monto a transferir: $150.000");
    expect(c.entrada).toMatchObject({ estudio: "DNX Estudio", datos: { paso: 1, cuotasPagadas: 1, cuotasTotales: 2 } });
  });

  it("el saldo a reclamar suma sólo las cuotas ya vencidas (una reprogramada a futuro no se reclama)", async () => {
    pedido("pe1", { cuotas: [{ id: "q-pe1", dueDate: "2026-12-24", monto: 150000 }, { id: "q2", dueDate: "2027-01-10", monto: 80000 }] });
    chat(2);
    cobranza("c1", { texto: TEXTO_CLAUDE, cuotaIds: ["q-pe1", "q2"], montoArs: "230000.00" });
    expect((await contextoDeCobranza("c1", AHORA))!.saldoArs).toBe(150000);
    // Si la reprogramaron toda a futuro, hoy no se debe nada de ese reclamo.
    B.datos.fotofficePedidoCuota.find((q) => q.id === "q-pe1")!.dueDate = dia("2027-01-05");
    expect((await contextoDeCobranza("c1", AHORA))!.saldoArs).toBe(0);
  });

  it("sin teléfono el contenido es el texto para copiar", async () => {
    pedido("pe1");
    B.datos.client[0]!.phone = null;
    cobranza("c1", { texto: TEXTO_CLAUDE });
    const c = (await contextoDeCobranza("c1", AHORA))!;
    expect(c.waId).toBeNull();
    expect(c.datos.via).toBe("COPIAR");
    expect(c.datos.contenido.startsWith(TEXTO_CLAUDE)).toBe(true);
    expect(c.datos.contenido).toContain("Monto a transferir: $150.000");
  });

  it("con la ventana cerrada muestra la plantilla; el paso 3 va como llamado y sin entrada para Claude", async () => {
    pedido("pe1");
    cobranza("c1", {});
    cobranza("c3", { paso: 3 });
    const c1 = (await contextoDeCobranza("c1", AHORA))!;
    expect(c1.ventanaAbierta).toBe(false);
    expect(c1.datos.via).toBe("PLANTILLA");
    expect(c1.datos.contenido).toContain("Plantilla de Meta «recordatorio_cuota»");
    const c3 = (await contextoDeCobranza("c3", AHORA))!;
    expect(c3.datos.via).toBe("LLAMADO");
    expect(c3.entrada).toBeNull();
    expect(await contextoDeCobranza("no-existe", AHORA)).toBeNull();
  });
});
