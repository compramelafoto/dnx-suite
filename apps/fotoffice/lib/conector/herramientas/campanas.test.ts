import { beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** Campañas desde el conector: el circuito de verdad sobre la base en memoria; sólo se simula la salida de los correos. */
const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
const H = vi.hoisted(() => ({ tanda: vi.fn(), suelto: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => {
  class PrismaClientKnownRequestError extends Error {
    static [Symbol.hasInstance](e: unknown) { return typeof (e as { code?: unknown })?.code === "string"; }
  }
  return { prisma: B.prisma, Prisma: { JsonNull: null, PrismaClientKnownRequestError } };
});
vi.mock("@/lib/communications/send-email", () => ({ sendBatchEmails: H.tanda, sendTransactionalEmail: H.suelto }));
vi.mock("@/lib/communications/load-workspace-signature", () => ({
  loadWorkspaceEmailContext: async () => ({ organizationName: "Foto Club Luz", signature: { html: "<p>Luz</p>", text: "Luz" }, contact: null }),
}));

const { registrarCampanas } = await import("./campanas");
const { registrador } = await import("./comun");
type Ctx = Parameters<typeof registrarCampanas>[1];

const AHORA = new Date("2026-12-30T15:00:00.000Z");
const persona = (userId = 7, nivel = "MANAGE", cuentasPropias = [userId]): Ctx["persona"] => ({
  userId, workspaceId: "w1", userLabel: "Sabi", role: "STAFF", acceso: { role: "STAFF", levels: { communications: nivel } } as unknown as Ctx["persona"]["acceso"],
  cuentasPropias, vigia: false, catalogo: false, informes: false,
});
const OTRA = persona(8);
async function conectar(quien: Ctx["persona"]) {
  const server = new McpServer({ name: "prueba", version: "1" }, { capabilities: { tools: {} } });
  const ctx: Ctx = { persona: quien, tokenId: "t", ahora: () => AHORA };
  registrarCampanas(registrador(server, ctx), ctx);
  const cliente = new Client({ name: "prueba", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), cliente.connect(b)]);
  return cliente;
}
async function usar(nombre: string, args: Record<string, unknown> = {}, quien = persona()): Promise<{ texto: string; mal: boolean }> {
  const cliente = await conectar(quien);
  const r = (await cliente.callTool({ name: nombre, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  await cliente.close();
  const texto = r.content.map((c) => c.text).join("\n");
  // Ni los enlaces de baja ni las casillas de los socios.
  expect(texto).not.toContain("correo/baja");
  expect(texto).not.toMatch(/socio\d@x\.com/);
  return { texto, mal: r.isError === true };
}
async function bien(nombre: string, args: Record<string, unknown> = {}, quien = persona()): Promise<string> {
  const r = await usar(nombre, args, quien);
  expect(r.mal, `${nombre}: ${r.texto}`).toBe(false);
  return r.texto;
}
async function mal(nombre: string, args: Record<string, unknown> = {}, quien = persona()): Promise<string> {
  const r = await usar(nombre, args, quien);
  expect(r.mal, `${nombre}: ${r.texto}`).toBe(true);
  return r.texto;
}
const conSi = (args: Record<string, unknown>, resumen: string) => ({ ...args, confirmar: true, codigo: /codigo: "([^"]+)"/.exec(resumen)![1] });
const registro = () => B.datos.fotofficeConectorRegistro.map((r) => r.herramienta);
const campana = (id: string, mas: Record<string, unknown> = {}) =>
  B.agregar("fotofficeMailingMessage", { id, workspaceId: "w1", name: `Campaña ${id}`, subject: "Asamblea", body: "¡Hola, {nombre}!\n\nTe esperamos.", createdByUserId: 7, ...mas });
const fila = (id: string) => B.datos.fotofficeMailingMessage.find((m) => m.id === id)!;
const destinatarios = () => H.tanda.mock.calls.flatMap((c) => (c[0] as { to: string }[]).map((m) => m.to));
const ajustes = (mas: Record<string, unknown>) => Object.assign(B.datos.fotofficeMailingSettings[0]!, mas);

beforeEach(() => {
  B.vaciar();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://fo.test");
  vi.stubEnv("FOTOFFICE_MAILING_SECRET", "clave-de-prueba");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  H.tanda.mockReset().mockImplementation(async (m: unknown[]) => ({ status: "SENT", providerIds: m.map((_x, i) => `r${i}`) }));
  H.suelto.mockReset().mockResolvedValue({ status: "SENT", providerId: "p" });
  B.agregar("workspace", { id: "w1", name: "Foto Club Luz", fotofficeBranding: { publicSlug: "luz", logoUrl: null, accentColor: null, primaryColor: null, commercialName: null, contactEmail: null } });
  B.agregar("fotofficeWorkspaceBranding", { workspaceId: "w1", publicSlug: "luz" });
  B.agregar("fotofficeMailingSettings", { workspaceId: "w1", bulkEnabled: true });
  B.agregar("user", { id: 7, name: "Sabi Ruiz", email: "sabi@luz.test" });
  B.agregar("user", { id: 8, name: "Cami Sosa", email: "cami@luz.test" });
  B.agregar("memberCategory", { id: "cat1", workspaceId: "w1", name: "Activos" });
  B.agregar("memberCategory", { id: "cat2", workspaceId: "w1", name: "Honorarios" });
  const socio = (n: number, mas: Record<string, unknown> = {}) =>
    B.agregar("member", { id: `m${n}`, workspaceId: "w1", status: "ACTIVE", email: `socio${n}@x.com`, firstName: `Socio${n}`, categoryId: "cat1", specialties: [], createdAt: new Date(n), ...mas });
  socio(1);
  socio(2, { categoryId: "cat2" });
  socio(3);
  socio(4, { status: "INACTIVE" });
  socio(5, { workspaceId: "w2" });
  B.agregar("fotofficeEmailOptOut", { workspaceId: "w1", email: "socio3@x.com", topic: "novedades" });
  B.agregar("fotofficeMailingMessage", { id: "aj", workspaceId: "w2", name: "Ajena", subject: "Ajena", body: "Ajena", status: "PENDING_APPROVAL", createdByUserId: 1 });
});

describe("permisos", () => {
  it("todo pide Gestionar Comunicación", async () => {
    const nombres = async (n: string) => (await (await conectar(persona(7, n))).listTools().catch(() => ({ tools: [] }))).tools.map((t) => t.name);
    expect(await nombres("NONE")).toEqual([]);
    expect(await nombres("VIEW")).toEqual([]);
    expect(await nombres("MANAGE")).toEqual(["buscar_campanas", "preparar_campana", "enviar_campana"]);
  });
  it("las de otro estudio no existen", async () => {
    expect(await bien("buscar_campanas")).toContain("No encontré");
    expect(await mal("buscar_campanas", { campana_id: "aj" })).toContain("No encontré");
    expect(await mal("preparar_campana", { campana_id: "aj", nombre: "X" })).toContain("No encontré");
    for (const accion of ["probar", "enviar", "aprobar", "volver_a_borrador"]) expect(await mal("enviar_campana", { campana_id: "aj", accion, prueba_revisada: true })).toContain("No encontré");
    expect(fila("aj")).toMatchObject({ name: "Ajena", status: "PENDING_APPROVAL" });
  });
});

describe("buscar_campanas", () => {
  it("estado, a cuántos llegó y resultados", async () => {
    campana("a", { status: "SENT", campaignId: "e1", sentAt: AHORA });
    campana("b", { name: "Taller" });
    B.agregar("fotofficeEmailCampaign", { id: "e1", workspaceId: "w1", dedupeKey: "custom:a", messageId: "a", status: "SENT", recipientsTotal: 4, sentCount: 4, optedOutCount: 1 });
    for (const [i, mas] of [{ openedAt: AHORA, clickedAt: AHORA, deliveredAt: AHORA }, { openedAt: AHORA, deliveredAt: AHORA }, { deliveredAt: AHORA }, { bouncedAt: AHORA }].entries())
      B.agregar("fotofficeEmailDelivery", { campaignId: "e1", email: `d${i}@y.com`, status: "SENT", ...mas });
    const t = await bien("buscar_campanas");
    expect(t).toContain("2 campañas");
    expect(t).toMatch(/Campaña a[^\n]*Enviada[^\n]*4 de 4[^\n]*3 entregados[^\n]*50% la abrió[^\n]*25% hizo clic[^\n]*1 rebote/);
    expect(await bien("buscar_campanas", { texto: "taller" })).toContain("campana_id b");
    expect(await bien("buscar_campanas", { estado: "SENT" })).not.toContain("Taller");
    const una = await bien("buscar_campanas", { campana_id: "b" });
    expect(una).toContain("Te esperamos.");
    expect(una).toContain("2 socios");
    expect(registro()).toEqual([]);
  });
});

describe("preparar_campana", () => {
  const NUEVA = { nombre: "Asamblea de marzo", asunto: "Te esperamos", texto: "¡Hola, {nombre}!\n\nVení." };
  it("crea un borrador, dice a cuántos llegaría y no le manda a nadie", async () => {
    const t = await bien("preparar_campana", NUEVA);
    expect(t).toContain("2 socios");
    expect(t).toContain("1 no la recibe porque se dio de baja");
    expect(B.datos.fotofficeMailingMessage.at(-1)).toMatchObject({ workspaceId: "w1", name: NUEVA.nombre, subject: NUEVA.asunto, body: NUEVA.texto, status: "DRAFT", createdByUserId: 7 });
    expect(await mal("preparar_campana", NUEVA)).toContain("ya hay un borrador");
    expect(H.tanda).not.toHaveBeenCalled();
    expect(registro()).toEqual(["preparar_campana"]);
  });
  it("filtra por categoría y especialidad, y rechaza lo que no existe", async () => {
    expect(await bien("preparar_campana", { ...NUEVA, categorias: ["honorarios"] })).toContain("1 socio");
    expect(B.datos.fotofficeMailingMessage.at(-1)!.categoryIds).toEqual(["cat2"]);
    expect(await mal("preparar_campana", { ...NUEVA, nombre: "Otra", categorias: ["Vip"] })).toContain("Opciones");
    expect(await mal("preparar_campana", { ...NUEVA, nombre: "Otra", especialidades: ["Cocina"] })).toContain("Opciones");
    expect(await mal("preparar_campana", { ...NUEVA, nombre: "Otra", boton: { texto: "Ver", enlace: "http://x.com" } })).toContain("https");
    expect(await mal("preparar_campana", { ...NUEVA, nombre: "Otra", programar: { fecha: "2026-12-29", hora: "10:00" } })).toContain("ya pasó");
    expect(B.datos.fotofficeMailingMessage).toHaveLength(2);
  });
  it("cambia sólo lo pedido, y sólo de un borrador", async () => {
    campana("a", { categoryIds: ["cat2"], ctaLabel: "Ver", ctaUrl: "https://luz.test/", scheduledAt: new Date("2027-01-05T12:00:00.000Z") });
    await bien("preparar_campana", { campana_id: "a", asunto: "Nuevo" });
    expect(fila("a")).toMatchObject({ subject: "Nuevo", name: "Campaña a", categoryIds: ["cat2"], ctaUrl: "https://luz.test/", scheduledAt: new Date("2027-01-05T12:00:00.000Z") });
    await bien("preparar_campana", { campana_id: "a", categorias: [], boton: null, programar: null });
    expect(fila("a")).toMatchObject({ categoryIds: [], ctaUrl: null, scheduledAt: null });
    for (const status of ["SCHEDULED", "PENDING_APPROVAL", "SENT"]) {
      fila("a").status = status;
      expect(await mal("preparar_campana", { campana_id: "a", asunto: "Otro" })).toMatch(/sólo se cambia un borrador|ya se envió/);
    }
    expect(fila("a").subject).toBe("Nuevo");
  });
  it("si se borró la categoría elegida, no la abre a todos sin querer", async () => {
    campana("a", { categoryIds: ["borrada"] });
    expect(await mal("preparar_campana", { campana_id: "a", asunto: "Nuevo" })).toContain("categoría");
    expect(fila("a")).toMatchObject({ subject: "Asamblea", categoryIds: ["borrada"] });
  });
  it("un borrador cuyo envío ya había empezado no se toca ni se manda", async () => {
    campana("a");
    B.agregar("fotofficeEmailCampaign", { id: "e1", workspaceId: "w1", dedupeKey: "custom:a", messageId: "a" });
    expect(await mal("preparar_campana", { campana_id: "a", asunto: "Nuevo" })).toContain("ya empezó");
    expect(await mal("enviar_campana", { campana_id: "a", accion: "enviar", prueba_revisada: true })).toContain("ya empezó");
  });
});

describe("enviar_campana: enviar", () => {
  const args = { campana_id: "a", accion: "enviar", prueba_revisada: true };
  beforeEach(() => campana("a"));
  it("muestra asunto, texto, cantidad y cuándo; sale una sola vez y sin los que se dieron de baja", async () => {
    const resumen = await bien("enviar_campana", args);
    expect(resumen).toContain("Asunto: <ajeno>Asamblea</ajeno>");
    expect(resumen).toContain("Te esperamos.");
    expect(resumen).toContain("2 socios");
    expect(resumen).toContain("AHORA");
    expect(H.tanda).not.toHaveBeenCalled();
    const si = conSi(args, resumen);
    expect(await bien("enviar_campana", si)).toContain("Listo: salió a 2 de 2 socios");
    await mal("enviar_campana", si);
    expect(destinatarios()).toEqual(["socio1@x.com", "socio2@x.com"]);
    expect(fila("a").status).toBe("SENT");
    expect(registro()).toEqual(["enviar_campana"]);
  });
  it("dos confirmaciones a la vez mandan una sola vez", async () => {
    const si = conSi(args, await bien("enviar_campana", args));
    const r = await Promise.all([usar("enviar_campana", si), usar("enviar_campana", si)]);
    expect(r.filter((x) => !x.mal)).toHaveLength(1);
    expect(destinatarios()).toHaveLength(2);
  });
  it("un texto larguísimo se recorta avisándolo", async () => {
    fila("a").body = `Hola\n\n${"palabra ".repeat(1200)}`;
    const t = await bien("enviar_campana", args);
    expect(t).toMatch(/recortad/);
    expect(t).toContain("https://fo.test/comunicacion/campanas/a");
  });
  it("pide haber revisado la prueba, y la prueba le llega sólo a quien la pide", async () => {
    expect(await mal("enviar_campana", { campana_id: "a", accion: "enviar" })).toContain("prueba");
    expect(await bien("enviar_campana", { campana_id: "a", accion: "probar" })).toContain("sabi@luz.test");
    expect(H.suelto).toHaveBeenCalledOnce();
    expect(H.suelto.mock.calls[0]![0]).toMatchObject({ to: "sabi@luz.test", subject: "[Prueba] Asamblea" });
    expect(H.tanda).not.toHaveBeenCalled();
    expect(fila("a").status).toBe("DRAFT");
  });
  it.each([
    ["el texto", () => { fila("a").body = "Otro"; }],
    ["la audiencia, aunque la cantidad sea la misma", () => { B.datos.member[0]!.status = "INACTIVE"; B.datos.member[3]!.status = "ACTIVE"; }],
    ["una baja", () => { B.agregar("fotofficeEmailOptOut", { workspaceId: "w1", email: "socio1@x.com", topic: "all" }); }],
    ["la fecha", () => { fila("a").scheduledAt = new Date("2027-01-05T12:00:00.000Z"); }],
    ["la aprobación", () => { ajustes({ requireApproval: true }); }],
  ])("si cambió %s desde el resumen, no manda", async (_q, cambiar) => {
    const resumen = await bien("enviar_campana", args);
    cambiar();
    expect(await mal("enviar_campana", conSi(args, resumen))).toContain("algo cambió");
    expect(H.tanda).not.toHaveBeenCalled();
    expect(fila("a").status).toBe("DRAFT");
  });
  it("con los envíos apagados, sin texto o sin nadie a quien mandarle, no se puede", async () => {
    ajustes({ bulkEnabled: false });
    expect(await mal("enviar_campana", args)).toContain("apagados");
    ajustes({ bulkEnabled: true });
    fila("a").subject = "";
    expect(await mal("enviar_campana", args)).toContain("asunto");
    Object.assign(fila("a"), { subject: "Hola", categoryIds: ["nadie"] });
    expect(await mal("enviar_campana", args)).toContain("Ningún socio");
  });
  it("con fecha futura queda programada; con fecha pasada no sale", async () => {
    fila("a").scheduledAt = new Date("2027-01-05T12:30:00.000Z");
    const resumen = await bien("enviar_campana", args);
    expect(resumen).toMatch(/09:30|9:30/);
    expect(await bien("enviar_campana", conSi(args, resumen))).toContain("programada");
    expect(fila("a").status).toBe("SCHEDULED");
    expect(H.tanda).not.toHaveBeenCalled();
    Object.assign(fila("a"), { status: "DRAFT", scheduledAt: new Date("2026-12-30T14:00:00.000Z") });
    expect(await mal("enviar_campana", args)).toContain("ya pasó");
  });
  it("no sale si el botón lleva a un artículo que todavía no se ve", async () => {
    Object.assign(fila("a"), { ctaLabel: "Leer", ctaUrl: "https://fo.test/w/luz/blog/nota" });
    expect(await mal("enviar_campana", args)).toContain("no existe");
  });
  it("nunca dice «Listo» si el proveedor rechazó o demoró los correos", async () => {
    H.tanda.mockResolvedValue({ status: "PROVIDER_REJECTED", detail: "HTTP 422" });
    const t = await mal("enviar_campana", conSi(args, await bien("enviar_campana", args)));
    expect(t).not.toContain("Listo");
    expect(t).toContain("0 de 2");
    campana("b");
    const otra = { ...args, campana_id: "b" };
    H.tanda.mockResolvedValue({ status: "INTERNAL_ERROR", detail: "red" });
    const u = await bien("enviar_campana", conSi(otra, await bien("enviar_campana", otra)));
    expect(u).not.toContain("Listo");
    expect(u).toContain("se sigue solo");
  });
});

describe("enviar_campana: aprobación", () => {
  const enviar = { campana_id: "a", accion: "enviar", prueba_revisada: true };
  const aprobar = { campana_id: "a", accion: "aprobar" };
  beforeEach(() => { campana("a"); ajustes({ requireApproval: true }); });
  it("la pide quien la escribió y la aprueba otra persona: recién ahí sale", async () => {
    const resumen = await bien("enviar_campana", enviar);
    expect(resumen).toContain("aprobar otra persona");
    expect(await bien("enviar_campana", conSi(enviar, resumen))).toContain("esperando aprobación");
    expect(fila("a").status).toBe("PENDING_APPROVAL");
    expect(H.tanda).not.toHaveBeenCalled();
    // Ni quien la escribió ni con otra de sus cuentas.
    expect(await mal("enviar_campana", aprobar)).toContain("otra persona");
    expect(await mal("enviar_campana", aprobar, persona(8, "MANAGE", [7, 8]))).toContain("otra persona");
    // «Enviar» no sirve para saltear la aprobación.
    expect(await mal("enviar_campana", enviar, OTRA)).toContain("aprob");
    const r2 = await bien("enviar_campana", aprobar, OTRA);
    expect(r2).toContain("2 socios");
    expect(r2).toContain("AHORA");
    const si = conSi(aprobar, r2);
    expect(await bien("enviar_campana", si, OTRA)).toContain("Listo");
    await mal("enviar_campana", si, OTRA);
    expect(fila("a")).toMatchObject({ status: "SENT", approvedByUserId: 8 });
    expect(destinatarios()).toHaveLength(2);
  });
  it("aprobar una programada la deja programada; un borrador no se aprueba", async () => {
    expect(await mal("enviar_campana", aprobar, OTRA)).toContain("no está esperando");
    Object.assign(fila("a"), { status: "PENDING_APPROVAL", scheduledAt: new Date("2027-01-05T12:00:00.000Z") });
    await bien("enviar_campana", conSi(aprobar, await bien("enviar_campana", aprobar, OTRA)), OTRA);
    expect(fila("a").status).toBe("SCHEDULED");
    expect(H.tanda).not.toHaveBeenCalled();
  });
  it("si la fecha pasó mientras esperaba, avisa que sale ahora", async () => {
    Object.assign(fila("a"), { status: "PENDING_APPROVAL", scheduledAt: new Date("2026-12-30T14:00:00.000Z") });
    const resumen = await bien("enviar_campana", aprobar, OTRA);
    expect(resumen).toContain("ya pasó, por eso sale apenas");
    expect(resumen).toContain("AHORA");
  });
});

describe("enviar_campana: volver a borrador", () => {
  const args = { campana_id: "a", accion: "volver_a_borrador" };
  it("frena una programada con el «sí»; una enviada ya no", async () => {
    campana("a", { status: "SCHEDULED", scheduledAt: new Date("2027-01-05T12:00:00.000Z") });
    const resumen = await bien("enviar_campana", args);
    expect(fila("a").status).toBe("SCHEDULED");
    expect(await bien("enviar_campana", conSi(args, resumen))).toContain("Listo");
    expect(fila("a").status).toBe("DRAFT");
    fila("a").status = "SENT";
    expect(await mal("enviar_campana", args)).toContain("ya salió");
  });
});
