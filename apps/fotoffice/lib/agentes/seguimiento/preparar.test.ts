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

const { prepararSeguimientos, avisosDeSeguimiento, contextoDeSeguimiento, SEGUIMIENTOS_POR_CORRIDA, plantilla2Aprobada } = await import("./preparar");
const { notaDeContesto } = await import("./mensaje");
const { waIdDe } = await import("../../bandeja/telefono");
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
const DIA_MS = 24 * HORA;
const TEXTO_CLAUDE = "Hola Laura, ¿cómo estás? Te escribimos por la propuesta para tus XV. DNX Estudio";

function botApi() {
  const llamadas: { metodo: string; cuerpo: Record<string, unknown> }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    llamadas.push({ metodo: String(url).split("/").pop()!, cuerpo: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 71 + llamadas.length } }), { status: 200 });
  }) as typeof fetch;
  return { f, llamadas };
}

let api = botApi();
let redactar = vi.fn<RedactarSeguimiento>(async () => ({ ok: true, texto: TEXTO_CLAUDE }));
const deps = (extra: { plantilla2Aprobada?: boolean } = {}) => ({ redactar, telegram: { fetch: api.f }, ...extra });

const telefonoDe = (n: number) => `341 555-${String(1000 + n)}`;

/**
 * Una consulta `l<n>` del contacto `c<n>` con su presupuesto `p<n>` (versión `v<n>`). Por omisión:
 * de la dueña 995, abierta, creada el 2027-01-02, presupuesto VISTO enviado el 05/01 y visto el 08/01.
 */
function consulta(
  n: number,
  d: {
    duena?: number | null; status?: string; creada?: Date; evento?: Date | null; presupuesto?: string | null; enviado?: Date;
    vista?: Date | null; validUntil?: Date | null; aceptado?: boolean; telefono?: string | null; email?: string | null; nombre?: string;
  } = {},
) {
  const leadId = `l${n}`;
  const creada = d.creada ?? ar("2027-01-02T10:00:00");
  const [firstName, lastName] = (d.nombre ?? `Laura Gómez${n}`).split(" ");
  B.agregar("client", {
    id: `c${n}`, workspaceId: WS, firstName, lastName: lastName ?? null, businessName: null,
    phone: d.telefono === undefined ? telefonoDe(n) : d.telefono, email: d.email ?? null,
  });
  B.agregar("serviceSalesLead", { id: leadId, workspaceId: WS, name: `Lead ${n}`, eventType: "XV", status: d.status ?? "QUOTED", createdAt: creada });
  B.agregar("fotofficeConsulta", {
    id: `fc${n}`, workspaceId: WS, leadId, clientId: `c${n}`, categoryId: "cat1", createdAt: creada,
    vendedoraUserId: d.duena === undefined ? DUENA : d.duena, eventStartsAt: d.evento === undefined ? ar("2027-03-14T21:00:00") : d.evento,
  });
  if (d.presupuesto === null) return;
  B.agregar("fotofficePresupuesto", {
    id: `p${n}`, workspaceId: WS, consultaLeadId: leadId, clientId: `c${n}`, status: d.presupuesto ?? "VISTO", currentVersionId: `v${n}`,
    acceptedVersionId: d.aceptado ? `v${n}` : null, validUntil: d.validUntil === undefined ? dia("2027-01-20") : d.validUntil, createdAt: creada,
  });
  B.agregar("fotofficePresupuestoVersion", {
    id: `v${n}`, workspaceId: WS, presupuestoId: `p${n}`, number: 1, items: [], totals: {}, sentAt: d.enviado ?? ar("2027-01-05T10:00:00"),
  });
  const vista = d.vista === undefined ? ar("2027-01-08T15:00:00") : d.vista;
  if (vista) B.agregar("fotofficePresupuestoVista", { id: `vi${n}`, workspaceId: WS, versionId: `v${n}`, viewedAt: vista });
}

/** El chat de WhatsApp del contacto `c<n>`, con su último mensaje entrante hace `horas`. */
function chat(n: number, horas: number) {
  B.agregar("fotofficeWaChat", {
    id: `ch${n}`, workspaceId: WS, canal: "WHATSAPP", waId: waIdDe(telefonoDe(n))!, clientId: `c${n}`,
    ultimoEntranteEn: new Date(AHORA.getTime() - horas * HORA), ultimoMensajeEn: AHORA,
  });
}

function mensaje(chatId: string, direccion: string, createdAt: Date, texto = "hola") {
  B.agregar("fotofficeWaMensaje", { id: `m-${chatId}-${createdAt.getTime()}`, workspaceId: WS, chatId, direccion, autor: direccion === "SISTEMA" ? "SISTEMA" : "CLIENTE", texto, createdAt });
}

function seguimiento(id: string, d: Record<string, unknown>) {
  B.agregar("fotofficeSeguimiento", {
    id, workspaceId: WS, consultaLeadId: "l1", presupuestoId: "p1", versionId: "v1", duenaUserId: DUENA, paso: 1,
    dia: dia("2027-01-10"), venceEn: new Date(AHORA.getTime() + 48 * HORA), creadaEn: AHORA, ...d,
  });
}

beforeEach(() => {
  B.vaciar();
  api = botApi();
  redactar = vi.fn<RedactarSeguimiento>(async () => ({ ok: true, texto: TEXTO_CLAUDE }));
  H.conPermiso = new Set([DUENA, OTRA]);
  vi.stubEnv("FOTOFFICE_PERIODISTA_WORKSPACE_ID", WS);
  vi.stubEnv("TELEGRAM_AGENTES_BOT_TOKEN", TOKEN);
  vi.stubEnv("FOTOFFICE_SEGUIMIENTO_PLANTILLA_2", "");
  vi.stubEnv("PRESUPUESTO_TOKEN_SECRET", "clave-de-prueba");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.fotoffice.test");
  B.agregar("fotofficeMiDiaAjustes", { workspaceId: WS, encendido: true, encendidoDesde: dia("2026-12-20"), respaldoUserId: 2, agentesEncendido: true });
  B.agregar("workspaceMembership", { id: "m995", workspaceId: WS, userId: DUENA, role: "WORKSPACE_MEMBER" });
  B.agregar("workspaceMembership", { id: "m997", workspaceId: WS, userId: OTRA, role: "WORKSPACE_MEMBER" });
  B.agregar("workspaceMembership", { id: "m1", workspaceId: WS, userId: DUENO, role: "WORKSPACE_OWNER" });
  B.agregar("user", { id: DUENA, name: "Sabi", email: "sabi@dnx.test" });
  B.agregar("user", { id: OTRA, name: "Cami", email: "cami@dnx.test" });
  B.agregar("fotofficeTelegramPersona", { workspaceId: WS, userId: DUENA, chatId: "9950" });
  B.agregar("fotofficeWaConexion", { workspaceId: WS, modo: "REAL", phoneNumberId: "111" });
  B.agregar("fotofficeWorkspaceBranding", { workspaceId: WS, publicSlug: "dnx", commercialName: "DNX Estudio" });
  B.agregar("workspace", { id: WS, name: "Espacio DNX" });
  B.agregar("fotofficeConsultaCategoria", { id: "cat1", workspaceId: WS, name: "XV", group: "Eventos" });
  // El agente se enciende con su responsable (Ruling 21).
  B.agregar("fotofficeAgenteResponsable", { id: "r-seg", workspaceId: WS, agente: "SEGUIMIENTO", userId: OTRA, plazoHoras: null });
});
afterEach(() => vi.unstubAllEnvs());

const filas = () => B.datos.fotofficeSeguimiento;

describe("prepararSeguimientos", () => {
  it("consulta de la dueña con presupuesto visto el 08/01 y el chat abierto: paso 1 redactado por Claude, a su Telegram", async () => {
    consulta(1);
    chat(1, 2);
    expect(SEGUIMIENTOS_POR_CORRIDA).toBe(15);
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 1, fallidos: 0 });

    expect(filas()).toHaveLength(1);
    const f = filas()[0]!;
    expect(f).toMatchObject({
      workspaceId: WS, consultaLeadId: "l1", presupuestoId: "p1", versionId: "v1", duenaUserId: DUENA, paso: 1, estado: "PENDIENTE",
      texto: TEXTO_CLAUDE, dia: dia("2027-01-10"),
    });
    expect((f.venceEn as Date).getTime()).toBe((f.creadaEn as Date).getTime() + 48 * HORA);

    expect(redactar).toHaveBeenCalledTimes(1);
    expect(redactar.mock.calls[0]![0]).toMatchObject({
      estudio: "DNX Estudio",
      datos: { paso: 1, nombre: "Laura Gómez1", categoria: "XV", fechaEvento: "2027-03-14", vistas: 1, opcionMasElegida: null },
    });

    expect(api.llamadas.map((l) => l.metodo)).toEqual(["sendMessage"]);
    const envio = api.llamadas[0]!.cuerpo;
    expect(envio.chat_id).toBe("9950");
    expect(String(envio.text)).toContain(TEXTO_CLAUDE);
    expect(String(envio.text)).toContain("https://app.fotoffice.test/w/dnx/presupuesto/");
    expect(JSON.stringify(envio.reply_markup)).toContain(`sc:a:${f.id}`);
    expect(B.datos.fotofficeAgenteMensaje).toEqual([expect.objectContaining({ agente: "SEGUIMIENTO", refId: f.id, chatId: "9950", tipo: "PROPUESTA" })]);
  });

  it("con los agentes apagados no hace nada", async () => {
    B.datos.fotofficeMiDiaAjustes[0]!.agentesEncendido = false;
    consulta(1);
    chat(1, 2);
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0 });
    expect(filas()).toHaveLength(0);
  });

  it("con los agentes vigentes pero sin responsable de SEGUIMIENTO no propone nada (interruptor propio)", async () => {
    B.datos.fotofficeAgenteResponsable.length = 0;
    consulta(1);
    chat(1, 2);
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0 });
    expect(filas()).toHaveLength(0);
  });

  it("con una responsable de SEGUIMIENTO que ya no es del equipo, tampoco", async () => {
    B.datos.workspaceMembership.splice(B.datos.workspaceMembership.findIndex((m) => m.userId === OTRA), 1);
    consulta(1);
    chat(1, 2);
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0 });
  });

  it("una dueña que ya no puede serlo (se fue del equipo o perdió el permiso) no recibe propuestas", async () => {
    consulta(1);
    chat(1, 2);
    H.conPermiso.delete(DUENA);
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0 });
    H.conPermiso.add(DUENA);
    B.datos.workspaceMembership.splice(B.datos.workspaceMembership.findIndex((m) => m.userId === DUENA), 1);
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0 });
    expect(filas()).toHaveLength(0);
    // La consulta conserva su dueña: sólo queda sin propuesta.
    expect(B.datos.fotofficeConsulta[0]).toMatchObject({ vendedoraUserId: DUENA });
  });

  it("con WhatsApp simulado no hace nada", async () => {
    B.datos.fotofficeWaConexion[0]!.modo = "SIMULADO";
    consulta(1);
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0 });
    expect(filas()).toHaveLength(0);
  });

  it("sin la ventana abierta: la fila queda sin texto, Claude no escribe y se muestra la plantilla de Meta", async () => {
    consulta(1);
    chat(1, 30);
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 1, fallidos: 0 });
    expect(filas()[0]).toMatchObject({ texto: "", paso: 1, duenaUserId: DUENA });
    expect(redactar).not.toHaveBeenCalled();
    const texto = String(api.llamadas[0]!.cuerpo.text);
    expect(texto).toContain("Plantilla de Meta «seguimiento_cotizacion»");
    expect(texto).toContain("no se puede corregir");
  });

  it("si Claude falla no se guarda nada y cuenta como fallido", async () => {
    consulta(1);
    chat(1, 2);
    redactar = vi.fn<RedactarSeguimiento>(async () => ({ ok: false, motivo: "sin respuesta" }));
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 1 });
    expect(filas()).toHaveLength(0);
  });

  it("la dueña sin Telegram: la fila se crea igual y no se manda nada", async () => {
    B.datos.fotofficeTelegramPersona.length = 0;
    consulta(1);
    chat(1, 2);
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 1, fallidos: 0 });
    expect(filas()).toHaveLength(1);
    expect(api.llamadas).toHaveLength(0);
  });

  it("consulta sin dueña o a nombre del dueño del espacio, con 2 días o más: la propuesta va a la responsable del agente y la consulta sigue sin dueña", async () => {
    B.agregar("fotofficeTelegramPersona", { workspaceId: WS, userId: OTRA, chatId: "9970" });
    consulta(1, { duena: null });
    consulta(2, { duena: DUENO });
    chat(1, 30);
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 2, fallidos: 0 });
    expect(filas().map((f) => [f.consultaLeadId, f.duenaUserId, f.paso, f.estado]).sort()).toEqual([
      ["l1", OTRA, 1, "PENDIENTE"],
      ["l2", OTRA, 1, "PENDIENTE"],
    ]);
    expect(B.datos.fotofficeConsulta.map((c) => c.vendedoraUserId)).toEqual([null, DUENO]);
    expect(api.llamadas.map((l) => l.cuerpo.chat_id)).toEqual(["9970", "9970"]);
    const texto = String(api.llamadas.find((l) => String(l.cuerpo.text).includes("Laura Gómez1"))!.cuerpo.text);
    expect(texto).toContain("Consulta sin dueña");
    // El cliente no recibe el nombre de ninguna vendedora: la plantilla lleva su nombre y el tipo de evento.
    expect(texto).toContain("Plantilla de Meta «seguimiento_cotizacion»");
    expect(texto).toContain("Nombre: Laura");
    expect(texto).not.toMatch(/Cami|Sabi/);
  });

  it("sin dueña con el chat abierto: Claude escribe firmado por el estudio, sin vendedora", async () => {
    consulta(1, { duena: null });
    chat(1, 2);
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 1, fallidos: 0 });
    expect(redactar.mock.calls[0]![0]).toMatchObject({ estudio: "DNX Estudio" });
    expect(JSON.stringify(redactar.mock.calls[0]![0])).not.toMatch(/Cami|Sabi/);
  });

  it("sin dueña: no la sigue con menos de 2 días, con una venta tomada en la Bandeja, ni con el agente apagado", async () => {
    consulta(1, { duena: null, creada: new Date(AHORA.getTime() - 1.5 * DIA_MS), enviado: new Date(AHORA.getTime() - 1.4 * DIA_MS), vista: null });
    consulta(2, { duena: null });
    B.agregar("fotofficeWaChat", {
      id: "ch2", workspaceId: WS, canal: "WHATSAPP", waId: waIdDe(telefonoDe(2))!, clientId: "c2", estado: "HUMANO", asignadoUserId: OTRA, vendedorUserId: OTRA,
      tomadoEn: AHORA, ultimoMensajeEn: AHORA,
    });
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0 });
    B.datos.fotofficeWaChat.length = 0;
    B.datos.fotofficeAgenteResponsable.length = 0;
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0 });
    expect(filas()).toHaveLength(0);
  });

  it("el tope de 15 es compartido: primero las que tienen dueña y después las sin dueña", async () => {
    for (let n = 1; n <= 14; n++) consulta(n, { duena: null, vista: null });
    consulta(15, { enviado: ar("2027-01-06T10:00:00"), vista: null });
    consulta(16, { enviado: ar("2027-01-06T10:00:00"), vista: null });
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 15, fallidos: 0 });
    const ids = filas().map((f) => f.consultaLeadId as string);
    expect(ids).toContain("l15");
    expect(ids).toContain("l16");
    expect(filas().filter((f) => f.duenaUserId === OTRA)).toHaveLength(13);
  });

  it("una pendiente sin dueña que alguien tomó en la Bandeja ya no hace falta", async () => {
    consulta(1, { duena: null });
    seguimiento("s1", { duenaUserId: OTRA, creadaEn: new Date(AHORA.getTime() - DIA_MS), dia: dia("2027-01-09") });
    B.agregar("fotofficeWaChat", {
      id: "ch1", workspaceId: WS, canal: "WHATSAPP", waId: waIdDe(telefonoDe(1))!, clientId: "c1", estado: "HUMANO", asignadoUserId: DUENA, vendedorUserId: DUENA,
      tomadoEn: AHORA, ultimoMensajeEn: AHORA,
    });
    await prepararSeguimientos(WS, AHORA, deps());
    expect(filas()[0]).toMatchObject({ id: "s1", estado: "YA_NO_HACE_FALTA" });
  });

  it("presupuesto vencido por validUntil: igual se propone y el mensaje lo avisa", async () => {
    consulta(1, { validUntil: dia("2027-01-07") });
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 1, fallidos: 0 });
    expect(filas()).toHaveLength(1);
    const texto = String(api.llamadas[0]!.cuerpo.text);
    expect(texto).toContain("El presupuesto venció el 07/01");
    expect(JSON.stringify(api.llamadas[0]!.cuerpo.reply_markup)).toContain("Renovar 15 días");
  });

  it("evento pasado, consulta ganada, presupuesto con pedido o aceptado, consulta de hace 91 días: sin filas", async () => {
    consulta(1, { evento: ar("2027-01-09T21:00:00") });
    consulta(2, { status: "WON" });
    consulta(3);
    B.agregar("fotofficePedido", {
      id: "pe3", workspaceId: WS, number: "N3", clientId: "c3", presupuestoId: "p3", status: "CONFIRMADO", items: [], totals: {}, totalArs: "0", createdAt: AHORA,
    });
    consulta(4, { presupuesto: "ACEPTADO", aceptado: true });
    consulta(5, { creada: new Date(AHORA.getTime() - 91 * DIA_MS) });
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0 });
    expect(filas()).toHaveLength(0);
  });

  it("el cliente escribió después del envío del presupuesto: sin filas", async () => {
    consulta(1);
    chat(1, 30);
    mensaje("ch1", "ENTRANTE", ar("2027-01-06T12:00:00"));
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0 });
    expect(filas()).toHaveLength(0);
  });

  it("dos corridas el mismo día dejan una sola fila", async () => {
    consulta(1);
    chat(1, 2);
    // Dos corridas a la vez: las dos ven la consulta sin propuesta; la clave única frena a la segunda.
    const [a, b] = await Promise.all([prepararSeguimientos(WS, AHORA, deps()), prepararSeguimientos(WS, AHORA, deps())]);
    expect(a.preparados + b.preparados).toBe(1);
    expect(a.fallidos + b.fallidos).toBe(0);
    expect(filas()).toHaveLength(1);
    // Una tercera, más tarde, ve la pendiente y no hace nada.
    expect(await prepararSeguimientos(WS, new Date(AHORA.getTime() + HORA), deps())).toEqual({ preparados: 0, fallidos: 0 });
    expect(filas()).toHaveLength(1);
    expect(api.llamadas).toHaveLength(1);
  });

  it("una pendiente de 7 días vence; una cuyo cliente contestó ya no hace falta", async () => {
    consulta(1);
    consulta(2);
    chat(2, 30);
    mensaje("ch2", "ENTRANTE", ar("2027-01-09T12:00:00"));
    seguimiento("s1", { creadaEn: new Date(AHORA.getTime() - 7 * DIA_MS), dia: dia("2027-01-03") });
    seguimiento("s2", { consultaLeadId: "l2", presupuestoId: "p2", versionId: "v2", creadaEn: new Date(AHORA.getTime() - DIA_MS), dia: dia("2027-01-09") });
    await prepararSeguimientos(WS, AHORA, deps());
    expect(filas().find((f) => f.id === "s1")).toMatchObject({ estado: "VENCIDA", resueltaEn: AHORA });
    expect(filas().find((f) => f.id === "s2")).toMatchObject({ estado: "YA_NO_HACE_FALTA", resueltaEn: AHORA });
  });

  it("paso 2 sin la ventana: sin la plantilla 2 aprobada no se propone; con ella, sí", async () => {
    consulta(1);
    seguimiento("s1", { estado: "ENVIADA", via: "PLANTILLA", resueltaEn: ar("2027-01-05T11:00:00"), creadaEn: ar("2027-01-05T09:00:00"), dia: dia("2027-01-05") });
    expect(plantilla2Aprobada()).toBe(false);
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 0, fallidos: 0 });
    expect(filas()).toHaveLength(1);
    expect(await prepararSeguimientos(WS, AHORA, deps({ plantilla2Aprobada: true }))).toEqual({ preparados: 1, fallidos: 0 });
    expect(filas().find((f) => f.id !== "s1")).toMatchObject({ paso: 2, texto: "" });
    expect(String(api.llamadas[0]!.cuerpo.text)).toContain("«segundo_seguimiento_cotizacion»");
  });

  it("sin WhatsApp: con correo sale por correo; sin nada, para copiar", async () => {
    consulta(1, { telefono: null, email: "laura@correo.test" });
    consulta(2, { telefono: null });
    await prepararSeguimientos(WS, AHORA, deps());
    const textos = api.llamadas.map((l) => String(l.cuerpo.text));
    expect(textos.some((t) => t.includes("Sale por correo"))).toBe(true);
    expect(textos.some((t) => t.includes("copiá el mensaje"))).toBe(true);
    const id1 = filas().find((f) => f.consultaLeadId === "l1")!.id as string;
    expect((await contextoDeSeguimiento(id1, AHORA))!.datos.via).toBe("CORREO");
    const id2 = filas().find((f) => f.consultaLeadId === "l2")!.id as string;
    const copia = (await contextoDeSeguimiento(id2, AHORA))!.datos;
    expect(copia.via).toBe("COPIA");
    expect(copia.contenido).toMatch(/^Hola Laura, te dejo el presupuesto: https:\/\/app\.fotoffice\.test\/w\/dnx\/presupuesto\//);
    expect(textos.some((t) => t.includes("Hola Laura, te dejo el presupuesto: https://"))).toBe(true);
  });

  it("presupuesto ya marcado VENCIDO: se propone con «Renovar 15 días y mandar»; una pendiente sobre él sigue pendiente", async () => {
    consulta(1, { presupuesto: "VENCIDO", validUntil: dia("2027-01-07") });
    consulta(2, { presupuesto: "VENCIDO", validUntil: dia("2027-01-07") });
    seguimiento("s2", { consultaLeadId: "l2", presupuestoId: "p2", versionId: "v2", creadaEn: new Date(AHORA.getTime() - DIA_MS), dia: dia("2027-01-09") });
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 1, fallidos: 0 });
    expect(filas().find((f) => f.id === "s2")).toMatchObject({ estado: "PENDIENTE" });
    const nueva = filas().find((f) => f.consultaLeadId === "l1")!;
    expect((await contextoDeSeguimiento(nueva.id as string, AHORA))!).toMatchObject({ vencido: true, datos: { vencidoEl: "2027-01-07" }, vigente: { abierta: true } });
    expect(String(api.llamadas[0]!.cuerpo.text)).toContain("El presupuesto venció el 07/01");
    expect(JSON.stringify(api.llamadas[0]!.cuerpo.reply_markup)).toContain("Renovar 15 días y mandar");
  });

  it("el tope de 15 es por día: dos corridas con 20 candidatas dejan 15 filas", async () => {
    for (let n = 1; n <= 20; n++) consulta(n);
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 15, fallidos: 0 });
    expect(await prepararSeguimientos(WS, new Date(AHORA.getTime() + 15 * 60_000), deps())).toEqual({ preparados: 0, fallidos: 0 });
    expect(filas()).toHaveLength(15);
  });

  it("17 candidatas: 15 filas, primero las vistas y después las más viejas", async () => {
    for (let n = 1; n <= 5; n++) consulta(n, { enviado: ar(`2027-01-0${n}T10:00:00`), vista: ar("2027-01-08T10:00:00") });
    for (let n = 6; n <= 17; n++) consulta(n, { presupuesto: "ENVIADO", vista: null, enviado: new Date(ar("2026-12-10T10:00:00").getTime() + n * DIA_MS) });
    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 15, fallidos: 0 });
    const leads = new Set(filas().map((f) => f.consultaLeadId));
    expect(leads.size).toBe(15);
    for (let n = 1; n <= 15; n++) expect(leads.has(`l${n}`)).toBe(true);
    expect(leads.has("l16")).toBe(false);
    expect(leads.has("l17")).toBe(false);
  });
});

describe("prepararSeguimientos: el plazo de la corrida", () => {
  const T = 1_000_000;
  const con = (quedan: number) => ({ ...deps(), limite: T + quedan, claude: { ahora: () => T } });

  it("con menos de 60 s no redacta: lo de la ventana abierta queda para la corrida siguiente y el resto se arma", async () => {
    consulta(1);
    chat(1, 2);
    consulta(2);
    expect(await prepararSeguimientos(WS, AHORA, con(59_000))).toEqual({ preparados: 1, fallidos: 0 });
    expect(redactar).not.toHaveBeenCalled();
    expect(filas().map((f) => f.consultaLeadId)).toEqual(["l2"]);

    expect(await prepararSeguimientos(WS, AHORA, deps())).toEqual({ preparados: 1, fallidos: 0 });
    expect(filas().map((f) => f.consultaLeadId).sort()).toEqual(["l1", "l2"]);
  });

  it("con tiempo, redacta sin pasarse del plazo", async () => {
    consulta(1);
    chat(1, 2);
    expect(await prepararSeguimientos(WS, AHORA, con(70_000))).toEqual({ preparados: 1, fallidos: 0 });
    expect(redactar.mock.calls[0]![1]).toBe(T + 40_000);
  });
});

describe("contextoDeSeguimiento", () => {
  it("trae las vistas y la opción más elegida para Claude, y lo vigente de la consulta", async () => {
    consulta(1);
    B.datos.fotofficePresupuestoVersion[0]!.totals = { alternativas: [{ id: "a", nombre: "Básico", masElegida: false }, { id: "b", nombre: "Full", masElegida: true }] };
    B.agregar("fotofficePresupuestoVista", { id: "vi1b", workspaceId: WS, versionId: "v1", viewedAt: ar("2027-01-09T10:00:00") });
    chat(1, 2);
    await prepararSeguimientos(WS, AHORA, deps());
    const c = (await contextoDeSeguimiento(filas()[0]!.id as string, AHORA))!;
    expect(c.entrada?.datos).toMatchObject({ vistas: 2, opcionMasElegida: "Full" });
    expect(c).toMatchObject({ ventanaAbierta: true, vencido: false, vigente: { abierta: true, respondio: false, senada: false } });
    expect(c.rutaPresupuesto).toMatch(/^w\/dnx\/presupuesto\//);
    expect(c.urlPresupuesto).toBe(`https://app.fotoffice.test/${c.rutaPresupuesto}`);
  });
});

describe("avisosDeSeguimiento", () => {
  it("con los agentes apagados no avisa nada", async () => {
    B.datos.fotofficeMiDiaAjustes[0]!.agentesEncendido = false;
    consulta(1, { duena: null });
    expect(await avisosDeSeguimiento(WS, DUENA, AHORA)).toEqual([]);
  });

  it("con los agentes vigentes pero sin responsable de SEGUIMIENTO no avisa nada", async () => {
    B.datos.fotofficeAgenteResponsable.length = 0;
    consulta(1, { duena: null });
    consulta(2, { presupuesto: null });
    expect(await avisosDeSeguimiento(WS, DUENA, AHORA)).toEqual([]);
  });

  it("consultas sin dueña: a quien tiene permiso de Consultas", async () => {
    consulta(1, { duena: null });
    consulta(2, { duena: DUENO });
    consulta(3);
    expect(await avisosDeSeguimiento(WS, OTRA, AHORA)).toContain("Hay 2 consultas sin dueña: tomalas en Consultas → Disponibles");
    H.conPermiso.delete(OTRA);
    expect(await avisosDeSeguimiento(WS, OTRA, AHORA)).toEqual([]);
  });

  it("consulta suya sin presupuesto: que le mande uno", async () => {
    consulta(1, { presupuesto: null, nombre: "Laura Gómez", creada: ar("2027-01-05T09:00:00") });
    consulta(2, { presupuesto: null, duena: OTRA });
    consulta(3, { presupuesto: null, creada: new Date(AHORA.getTime() - 91 * DIA_MS) });
    expect(await avisosDeSeguimiento(WS, DUENA, AHORA)).toEqual(["Mandale presupuesto a Laura Gómez (consulta del 05/01)"]);
  });

  it("un cliente que contestó su seguimiento en las últimas 24 h", async () => {
    consulta(1, { nombre: "Laura Gómez" });
    chat(1, 1);
    consulta(2, { nombre: "Ana Ruiz" });
    chat(2, 30);
    consulta(3, { nombre: "Eva Paz" });
    chat(3, 1);
    mensaje("ch1", "SISTEMA", new Date(AHORA.getTime() - 2 * HORA), notaDeContesto("Laura Gómez", "Sabi"));
    mensaje("ch2", "SISTEMA", new Date(AHORA.getTime() - 25 * HORA), notaDeContesto("Ana Ruiz", "Sabi"));
    mensaje("ch3", "SISTEMA", new Date(AHORA.getTime() - 2 * HORA), notaDeContesto("Eva Paz", "Cami"));
    const avisos = await avisosDeSeguimiento(WS, DUENA, AHORA);
    expect(avisos).toContain("Laura Gómez contestó tu seguimiento");
    expect(avisos.some((a) => a.includes("Ana Ruiz") || a.includes("Eva Paz"))).toBe(false);
  });

  it("paso 2 con la ventana cerrada y sin la plantilla 2: esperando a Meta", async () => {
    consulta(1);
    seguimiento("s1", { estado: "ENVIADA", via: "PLANTILLA", resueltaEn: ar("2027-01-05T11:00:00"), creadaEn: ar("2027-01-05T09:00:00"), dia: dia("2027-01-05") });
    expect(await avisosDeSeguimiento(WS, DUENA, AHORA)).toContain("Esperando que Meta apruebe la plantilla del segundo seguimiento");
    expect(await avisosDeSeguimiento(WS, OTRA, AHORA)).not.toContain("Esperando que Meta apruebe la plantilla del segundo seguimiento");
    vi.stubEnv("FOTOFFICE_SEGUIMIENTO_PLANTILLA_2", "1");
    expect(await avisosDeSeguimiento(WS, DUENA, AHORA)).not.toContain("Esperando que Meta apruebe la plantilla del segundo seguimiento");
  });
});
