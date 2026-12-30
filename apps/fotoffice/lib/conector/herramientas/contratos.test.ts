import { beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** Contratos desde el conector: servicios de verdad sobre la base en memoria; sólo se simula el correo. */
const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
const H = vi.hoisted(() => ({ correo: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null } }));
vi.mock("@/lib/communications/send-email", () => ({ sendTransactionalEmail: H.correo }));
vi.mock("@/lib/communications/load-workspace-signature", () => ({
  loadWorkspaceEmailContext: async () => ({ organizationName: "Estudio Luz", signature: { html: "<p>Luz</p>", text: "Luz" }, contact: { email: "hola@luz.test", phone: null, whatsapp: null, website: null, instagram: null, city: null } }),
}));
vi.mock("@/lib/presupuestos/sitio", () => ({ sitioDelWorkspace: async (ws: string) => ({ workspaceId: ws, slug: "luz", customDomain: null, nombre: "Luz", logoUrl: null, whatsapp: null, email: null }) }));

const { registrarContratos } = await import("./contratos");
const { registrador } = await import("./comun");
type Ctx = Parameters<typeof registrarContratos>[1];

let ahora: Date;
const persona = (nivel: "NONE" | "VIEW" | "MANAGE" = "MANAGE", workspaceId = "w1"): Ctx["persona"] => ({
  userId: 7, workspaceId, userLabel: "Sabi", role: "STAFF", acceso: { role: "STAFF", levels: { contracts: nivel } } as Ctx["persona"]["acceso"],
  cuentasPropias: [7], vigia: false, catalogo: false, informes: false,
});
async function conectar(quien: Ctx["persona"]) {
  const server = new McpServer({ name: "prueba", version: "1" }, { capabilities: { tools: {} } });
  const ctx: Ctx = { persona: quien, tokenId: "t", ahora: () => ahora };
  registrarContratos(registrador(server, ctx), ctx);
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
  // Nunca sale un enlace de firma ni la huella de un token.
  expect(texto).not.toMatch(/\/w\/luz\//);
  for (const f of B.datos.fotofficeContratoFirmante) expect(texto).not.toContain(String(f.tokenHash));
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
const contrato = () => B.datos.fotofficeContrato.find((c) => c.workspaceId === "w1")!;
const firmantes = () => B.datos.fotofficeContratoFirmante;
const correos = () => H.correo.mock.calls.map((c) => (c[0] as { to: string }).to);
const registro = () => B.datos.fotofficeConectorRegistro.map((r) => r.herramienta);
const crear = async () => {
  await bien("crear_contrato", { pedido_id: "P-7" });
  return { contrato_id: contrato().id as string };
};
const enviado = async () => {
  const args = await crear();
  await bien("enviar_contrato", conSi(args, await bien("enviar_contrato", args)));
  H.correo.mockClear();
  return args;
};

beforeEach(() => {
  B.vaciar();
  ahora = new Date("2026-12-30T15:00:00.000Z");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://fo.test");
  vi.stubEnv("PRESUPUESTO_TOKEN_SECRET", "clave-de-prueba");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  H.correo.mockReset().mockResolvedValue({ status: "SENT", providerId: "p" });
  B.agregar("client", { id: "c1", workspaceId: "w1", kind: "PERSONA", firstName: "Ana", lastName: "Gómez", businessName: null, email: "ana@x.com", phone: null, docType: "DNI", docNumber: "30.111", address: "Mitre 1", city: "Rosario" });
  B.agregar("client", { id: "c2", workspaceId: "w1", kind: "PERSONA", firstName: "Luis", lastName: "Pérez", businessName: null, email: "luis@x.com", phone: null, docType: null, docNumber: null, address: null, city: null });
  B.agregar("client", { id: "aj", workspaceId: "w2", kind: "PERSONA", firstName: "Otra", lastName: "Ajena", businessName: null, email: "o@x.com" });
  B.agregar("fotofficePedido", { id: "p1", workspaceId: "w1", number: "P-7", clientId: "c1", status: "CONFIRMADO", totalArs: "150000.00", items: [], totals: {}, eventLabel: "Casamiento", eventDate: null });
  B.agregar("fotofficePedido", { id: "p-aj", workspaceId: "w2", number: "P-1", clientId: "aj", status: "CONFIRMADO", totalArs: "1.00", items: [], totals: {} });
  B.agregar("fotofficePedidoContratante", { workspaceId: "w1", pedidoId: "p1", orden: 2, clientId: "c2" });
  B.agregar("fotofficeContratoPlantilla", { id: "t1", workspaceId: "w1", name: "Contrato de boda", body: "Entre [empresa_nombre] y [contratante1_nombre] ([contratante1_documento]) por [evento].", isActive: true, order: 0 });
  B.agregar("fotofficeContratoPlantilla", { id: "t-off", workspaceId: "w1", name: "Vieja", body: "x", isActive: false, order: 1 });
  B.agregar("fotofficeContratoAjustes", { workspaceId: "w1", companyName: "Estudio Luz" });
  B.agregar("fotofficeContrato", { id: "k-aj", workspaceId: "w2", pedidoId: "p-aj", clientId: "aj", number: "C-9", name: "Ajeno", bodyText: "x" });
});

describe("permisos", () => {
  it("sin Ver no hay herramientas; con Ver, sólo buscar", async () => {
    const nombres = async (n: "NONE" | "VIEW" | "MANAGE") => (await (await conectar(persona(n))).listTools().catch(() => ({ tools: [] }))).tools.map((t) => t.name);
    expect(await nombres("NONE")).toEqual([]);
    expect(await nombres("VIEW")).toEqual(["buscar_contratos"]);
    expect(await nombres("MANAGE")).toEqual(["buscar_contratos", "crear_contrato", "enviar_contrato", "anular_contrato"]);
  });
  it("lo de otro estudio no existe", async () => {
    expect(await bien("buscar_contratos")).toContain("No encontré");
    expect(await mal("crear_contrato", { pedido_id: "p-aj" })).toContain("No encontré");
    expect(await mal("enviar_contrato", { contrato_id: "k-aj" })).toContain("No encontré");
    expect(await mal("anular_contrato", { contrato_id: "k-aj", motivo: "x" })).toContain("No encontré");
    expect(B.datos.fotofficeContrato).toHaveLength(1);
  });
});

describe("crear_contrato", () => {
  it("arma el borrador, dice quién firma y no lo duplica", async () => {
    const t = await bien("crear_contrato", { pedido_id: "P-7", plantilla: "boda" });
    expect(t).toContain("borrador");
    expect(t).toContain("Gómez, Ana");
    expect(t).toContain("luis@x.com");
    expect(contrato()).toMatchObject({ workspaceId: "w1", pedidoId: "p1", status: "BORRADOR", createdByUserId: 7 });
    expect(await mal("crear_contrato", { pedido_id: "p1" })).toContain("ya tiene");
    expect(B.datos.fotofficeContrato).toHaveLength(2);
    await bien("crear_contrato", { pedido_id: "p1", crear_otro: true });
    expect(B.datos.fotofficeContrato).toHaveLength(3);
    expect(H.correo).not.toHaveBeenCalled();
    expect(registro()).toEqual(["crear_contrato", "crear_contrato"]);
  });
  it("dice cuáles datos faltan", async () => {
    B.datos.client[0]!.docType = B.datos.client[0]!.docNumber = null;
    B.datos.client[1]!.email = null;
    const t = await bien("crear_contrato", { pedido_id: "p1" });
    expect(t).toContain("Documento del contratante 1");
    expect(t).toMatch(/correo.*Pérez, Luis/);
  });
  it("sin contratante, o con una plantilla que no está, no crea nada", async () => {
    expect(await mal("crear_contrato", { pedido_id: "p1", plantilla: "vieja" })).toContain("Contrato de boda");
    B.datos.client.splice(0, 1);
    expect(await mal("crear_contrato", { pedido_id: "p1" })).toContain("contratante");
    expect(B.datos.fotofficeContrato).toHaveLength(1);
  });
});

describe("enviar_contrato", () => {
  it("el resumen dice a quién le llega y el «sí» lo manda una sola vez", async () => {
    const args = await crear();
    const resumen = await bien("enviar_contrato", args);
    for (const x of ["Gómez, Ana", "ana@x.com", "Pérez, Luis", "luis@x.com", "para firmar"]) expect(resumen).toContain(x);
    expect(contrato().status).toBe("BORRADOR");
    expect(H.correo).not.toHaveBeenCalled();
    const si = conSi(args, resumen);
    expect(await bien("enviar_contrato", si)).toContain("Listo");
    expect(contrato().status).toBe("ENVIADO");
    expect(correos()).toEqual(["ana@x.com", "luis@x.com"]);
    await mal("enviar_contrato", si);
    expect(H.correo).toHaveBeenCalledTimes(2);
    expect(registro()).toEqual(["crear_contrato", "enviar_contrato"]);
  });
  it("si cambia el texto o el correo después del resumen, el código no sirve", async () => {
    const args = await crear();
    const resumen = await bien("enviar_contrato", args);
    const texto = contrato().bodyText;
    contrato().bodyText = "Otro texto";
    expect(await mal("enviar_contrato", conSi(args, resumen))).toContain("algo cambió");
    contrato().bodyText = texto;
    B.datos.client[0]!.email = "otra@x.com";
    expect(await mal("enviar_contrato", conSi(args, resumen))).toContain("algo cambió");
    expect(H.correo).not.toHaveBeenCalled();
    expect(contrato().status).toBe("BORRADOR");
  });
  it("muestra los datos vacíos y frena antes si falta un correo", async () => {
    B.datos.client[0]!.docType = B.datos.client[0]!.docNumber = null;
    const args = await crear();
    const resumen = await bien("enviar_contrato", args);
    expect(resumen).toContain("Documento del contratante 1");
    B.datos.client[1]!.email = null;
    expect(await mal("enviar_contrato", args)).toContain("Pérez, Luis");
  });
  it("reenvía sólo a quien no firmó, y repetir el código no manda otro", async () => {
    const args = await enviado();
    firmantes()[0]!.signedAt = ahora;
    contrato().status = "FIRMADO_PARCIAL";
    const resumen = await bien("enviar_contrato", args);
    expect(resumen).toContain("luis@x.com");
    expect(resumen).not.toContain("ana@x.com");
    const si = conSi(args, resumen);
    expect(await bien("enviar_contrato", si)).toContain("Listo");
    await mal("enviar_contrato", si);
    expect(correos()).toEqual(["luis@x.com"]);
  });
  it("si alguien firma entre el resumen y el «sí», no reenvía", async () => {
    const args = await enviado();
    const resumen = await bien("enviar_contrato", args);
    firmantes()[1]!.signedAt = ahora;
    await mal("enviar_contrato", conSi(args, resumen));
    expect(H.correo).not.toHaveBeenCalled();
  });
  it("a uno solo, y avisa si el correo no salió", async () => {
    const args = { ...(await enviado()), firmante_id: firmantes()[0]!.id as string };
    H.correo.mockResolvedValue({ status: "PROVIDER_REJECTED", detail: "HTTP 500" });
    const t = await mal("enviar_contrato", conSi(args, await bien("enviar_contrato", args)));
    expect(t).toContain("NO salió");
    expect(correos()).toEqual(["ana@x.com"]);
    await mal("enviar_contrato", { ...args, firmante_id: "nadie" });
  });
  it("con el correo automático apagado no lo deja enviado a medias", async () => {
    const args = await crear();
    B.agregar("fotofficeMessageTemplate", { workspaceId: "w1", systemKey: "CONTRATO_ENVIO", channel: "EMAIL", entityType: "CONTRATO", name: "x", subject: "a", body: "b", enabled: false, order: 1 });
    expect(await mal("enviar_contrato", args)).toContain("apagado");
    expect(contrato().status).toBe("BORRADOR");
  });
});

describe("buscar_contratos", () => {
  it("por cliente, estado y quién no firmó", async () => {
    await enviado();
    firmantes()[0]!.signedAt = ahora;
    contrato().status = "FIRMADO_PARCIAL";
    const t = await bien("buscar_contratos", { sin_firmar: true }, persona("VIEW"));
    expect(t).toContain("Falta que firme");
    expect(t).toMatch(/Pérez, Luis[^\n]*Pendiente/);
    expect(t).toContain("https://fo.test/contratos/");
    expect(t).not.toContain("Ajen");
    // Al segundo contratante también se lo encuentra.
    expect(await bien("buscar_contratos", { cliente_id: "c2" })).toContain("1 contratos");
    expect(await bien("buscar_contratos", { texto: "gomez" })).toContain("1 contratos");
    expect(await bien("buscar_contratos", { estado: "BORRADOR" })).toContain("No encontré");
    expect(await bien("buscar_contratos", { cliente_id: "aj" })).toContain("No encontré");
  });
});

describe("anular_contrato", () => {
  it("pide el «sí», anula una vez y no le escribe a nadie", async () => {
    const args = { ...(await enviado()), motivo: "Se suspendió la fiesta" };
    const resumen = await bien("anular_contrato", args);
    expect(resumen).toContain("Se suspendió la fiesta");
    expect(contrato().status).toBe("ENVIADO");
    const si = conSi(args, resumen);
    expect(await bien("anular_contrato", si)).toContain("Listo");
    expect(contrato()).toMatchObject({ status: "ANULADO", voidReason: "Se suspendió la fiesta" });
    expect(await bien("anular_contrato", si)).toContain("ya estaba anulado");
    expect(H.correo).not.toHaveBeenCalled();
    expect(registro().filter((r) => r === "anular_contrato")).toHaveLength(1);
  });
  it("si lo firmaron entre medio, no lo anula", async () => {
    const args = { ...(await enviado()), motivo: "x" };
    const resumen = await bien("anular_contrato", args);
    firmantes()[0]!.signedAt = ahora;
    contrato().status = "FIRMADO_PARCIAL";
    expect(await mal("anular_contrato", conSi(args, resumen))).toContain("algo cambió");
    contrato().status = "FIRMADO";
    expect(await mal("anular_contrato", args)).toContain("firmado");
    expect(contrato().status).toBe("FIRMADO");
  });
});
