import { beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** Facturación contra los servicios de verdad y la base en memoria. Nada de esto puede hablar con ARCA. */
const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null, PrismaClientKnownRequestError: class extends Error {} } }));
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(), requireAuth: vi.fn() }));
vi.mock("@/lib/workspace", () => ({ resolveActiveWorkspace: vi.fn(), requireActiveWorkspace: vi.fn() }));
const ARCA = vi.hoisted(() => ({ salio: vi.fn(() => { throw new Error("No se puede hablar con ARCA desde el conector"); }) }));
vi.mock("@/lib/invoicing/soap", () => ({ crearTransporte: ARCA.salio }));

const { registrador } = await import("./comun");
const { registrarFacturacion } = await import("./facturacion");

// 15:00 en Buenos Aires: hoy es 2026-12-28.
const AHORA = new Date("2026-12-28T18:00:00.000Z");
type Persona = Parameters<typeof registrarFacturacion>[1]["persona"];
const persona = (p: Partial<Persona> = {}, levels: Record<string, string> = { invoicing: "MANAGE", reports: "VIEW" }): Persona => {
  const role = p.role ?? "WORKSPACE_OWNER";
  return { userId: 4, workspaceId: "w1", userLabel: "Daniel", role, acceso: { role, levels } as Persona["acceso"], cuentasPropias: [4], vigia: false, catalogo: true, informes: true, ...p };
};
const OTRO = persona({ userId: 9, workspaceId: "w2" });

async function conectar(quien: Persona): Promise<Client> {
  const ctx = { persona: quien, tokenId: "t", ahora: () => AHORA };
  const server = new McpServer({ name: "prueba", version: "1" });
  // Con una de más, el listado existe aunque la persona no tenga ninguna de las nuestras.
  server.registerTool("otra", {}, async () => ({ content: [] }));
  registrarFacturacion(registrador(server, ctx), ctx);
  const cliente = new Client({ name: "prueba", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), cliente.connect(b)]);
  return cliente;
}
const nombres = async (quien: Persona) => (await (await conectar(quien)).listTools()).tools.map((t) => t.name).filter((n) => n !== "otra").sort();
async function usar(nombre: string, args: Record<string, unknown> = {}, quien = persona()): Promise<{ texto: string; mal: boolean }> {
  const cliente = await conectar(quien);
  const r = (await cliente.callTool({ name: nombre, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  await cliente.close();
  return { texto: r.content.map((c) => c.text).join("\n").replace(/\u00a0/g, " "), mal: r.isError === true };
}

const comprobantes = () => B.datos.fotofficeInvoice;

beforeEach(() => {
  B.vaciar();
  ARCA.salio.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  B.agregar("fotofficeFiscalProfile", { workspaceId: "w1", cuit: "20111111112", razonSocial: "Daniel", ivaCondition: "MONOTRIBUTO", domicilioFiscal: "San Luis 1", defaultPointOfSale: 3, activeEnvironment: "PRODUCCION" });
  B.agregar("fotofficeArcaCredential", { workspaceId: "w1", environment: "PRODUCCION", status: "ACTIVA", certExpiresAt: new Date("2028-01-01T00:00:00Z"), certPem: "CERT-SECRETO", keyCiphertext: "CLAVE-SECRETA" });
  B.agregar("client", { id: "cli", workspaceId: "w1", kind: "PERSONA", firstName: "Laura", lastName: "Pérez", businessName: null, docType: "DNI", docNumber: "30.111.222", ivaCondition: "CONSUMIDOR_FINAL", address: "Mitre 5", city: "Rosario" });
  B.agregar("client", { id: "emp", workspaceId: "w1", kind: "EMPRESA", firstName: null, lastName: null, businessName: "Club Norte", docType: null, docNumber: null, ivaCondition: "RESPONSABLE_INSCRIPTO", address: null, city: null });
  const pedido = (id: string, number: string, d = {}) => B.agregar("fotofficePedido", { id, workspaceId: "w1", number, clientId: "cli", items: [], totals: {}, totalArs: "100000.00", eventDate: new Date("2026-12-20T00:00:00Z"), eventLabel: "Boda", ...d });
  pedido("ped", "2026-0001");
  pedido("pedemp", "2026-0002", { clientId: "emp" });
  pedido("cancelado", "2026-0003", { status: "CANCELADO" });
  pedido("deotro", "2026-0009", { workspaceId: "w2" });
  B.agregar("sale", { id: "venta", workspaceId: "w1", saleNumber: 12, status: "COMPLETADA", clientId: null, totalArs: "9000.00", occurredAt: AHORA, items: [{ description: "Copias", qty: 10, unitPriceArs: "1000.00", lineTotalArs: "10000.00" }] });
  const f = (id: string, d: Record<string, unknown>) =>
    B.agregar("fotofficeInvoice", { id, workspaceId: "w1", environment: "PRODUCCION", pointOfSale: 3, cbteTipo: 11, cbteNumero: 1, cbteFch: "20261210", receptorName: "Laura Pérez", impTotal: "40000.00", status: "AUTORIZADA", cae: "7512", saleId: null, pedidoId: null, createdAt: new Date("2026-12-10T15:00:00Z"), events: [], ...d });
  f("f1", { pedidoId: "ped" });
  f("f2", { cbteNumero: 2, status: "RECHAZADA", receptorName: "Club Norte", impTotal: "5000.00", events: [{ type: "RECHAZADA", note: "10016 fecha" }] });
  f("f3", { cbteNumero: 1, environment: "HOMOLOGACION", impTotal: "123.00" });
  f("f4", { workspaceId: "w2", receptorName: "Secreto", impTotal: "77777.00" });
});

describe("permisos", () => {
  it("buscar pide Ver en Facturación; preparar, Gestionar; el monotributo, Informes", async () => {
    expect(await nombres(persona())).toEqual(["buscar_facturas", "estado_monotributo", "preparar_factura"]);
    expect(await nombres(persona({ role: "STAFF" }, { invoicing: "VIEW" }))).toEqual(["buscar_facturas"]);
    expect(await nombres(persona({ role: "STAFF" }, { reports: "VIEW" }))).toEqual(["estado_monotributo"]);
    expect(await nombres(persona({ role: "STAFF", informes: false }, { cash: "MANAGE", orders: "MANAGE" }))).toEqual([]);
  });
});

describe("buscar facturas", () => {
  it("lista con estado y número, marca las de prueba y no las suma", async () => {
    const { texto } = await usar("buscar_facturas");
    expect(texto).toContain("0003-00000001");
    expect(texto).toMatch(/Autorizadas por ARCA: \$ 40\.000,00/);
    expect(texto).toMatch(/\$ 123,00[^\n]*PRUEBA/);
    expect(texto).toContain("10016 fecha");
    for (const no of ["Secreto", "77.777"]) expect(texto).not.toContain(no);
  });
  it("filtra por estado, fecha, nombre y número", async () => {
    expect((await usar("buscar_facturas", { estado: "RECHAZADA" })).texto).not.toContain("Laura");
    expect((await usar("buscar_facturas", { buscar: "club" })).texto).not.toContain("Laura");
    expect((await usar("buscar_facturas", { buscar: "0003-00000002" })).texto).not.toContain("Laura");
    expect((await usar("buscar_facturas", { desde: "2026-12-11" })).texto).toContain("No hay");
    expect((await usar("buscar_facturas", { desde: "2026-02-31" })).mal).toBe(true);
    expect((await usar("buscar_facturas", { limite: 1 })).texto).toContain("saltear");
  });
});

describe("preparar una factura", () => {
  it("muestra qué se facturaría y el enlace, sin escribir ni llamar a ARCA", async () => {
    const antes = JSON.stringify(B.datos);
    const { texto, mal } = await usar("preparar_factura", { pedido_id: "2026-0001" });
    expect(mal).toBe(false);
    for (const parte of ["Factura C", "Producción", "Pérez, Laura", "DNI 30111222", "Servicios", "$ 60.000,00", "ya facturado", "/facturacion/nueva?pedido=ped", "No se emitió nada"]) expect(texto).toContain(parte);
    expect(texto).not.toMatch(/SECRET/);
    expect(JSON.stringify(B.datos)).toBe(antes);
    expect(ARCA.salio).not.toHaveBeenCalled();
  });
  it("dice qué datos fiscales faltan del cliente y del estudio", async () => {
    const { texto } = await usar("preparar_factura", { pedido_id: "pedemp" });
    expect(texto).toContain("CUIT");
    expect(texto).toContain("no tiene documento cargado");
    // Sin documento, la pantalla la emite a consumidor final: por eso no es algo que la trabe.
    expect(texto).toContain("Comprador: Consumidor final sin identificar\n");
    expect(texto).toContain("No falta ningún dato fiscal");
    B.datos.fotofficeArcaCredential[0]!.certExpiresAt = new Date("2026-01-01T00:00:00Z");
    expect((await usar("preparar_factura", { pedido_id: "ped" })).texto).toContain("vencido");
    B.datos.fotofficeFiscalProfile = [];
    expect((await usar("preparar_factura", { pedido_id: "ped" })).texto).toContain("Faltan los datos fiscales");
  });
  it("una venta de mostrador va con sus renglones y el descuento", async () => {
    const { texto } = await usar("preparar_factura", { venta: "12" });
    for (const parte of ["10 × ", "Copias", "Descuento", "$ 9.000,00", "Consumidor final", "Productos", "?venta=venta"]) expect(texto).toContain(parte);
    B.datos.fotofficeInvoice[0]!.saleId = "venta";
    expect((await usar("preparar_factura", { venta: "12" })).texto).toContain("ya tiene");
  });
  it("no prepara de más, ni lo cancelado, ni lo de otro estudio", async () => {
    for (const mal of [{ pedido_id: "ped", importe: 60000.01 }, { pedido_id: "cancelado" }, { pedido_id: "deotro" }, { pedido_id: "2026-0009" }, {}, { pedido_id: "ped", venta: "12" }, { venta: "99" }, { venta: "12", importe: 5 }]) expect((await usar("preparar_factura", mal)).mal, JSON.stringify(mal)).toBe(true);
    B.datos.sale[0]!.status = "ANULADA";
    expect((await usar("preparar_factura", { venta: "12" })).mal).toBe(true);
    expect(comprobantes()).toHaveLength(4);
  });
});

describe("monotributo", () => {
  beforeEach(() => {
    B.agregar("fotofficeInformesAjustes", { workspaceId: "w1", minBalanceArs: null, monotributoCategory: "C", monotributoCapArs: "200000.00", monotributoWarnPct: 80 });
    const mov = (d: Record<string, unknown>) => B.agregar("cashMovement", { workspaceId: "w1", accountId: "a", kind: "INGRESO", amountArs: "150000.00", occurredAt: new Date("2026-12-10T15:00:00Z"), description: "x", ...d });
    mov({});
    mov({ occurredAt: new Date("2025-06-10T15:00:00Z") });
    mov({ workspaceId: "w2" });
  });
  it("da lo cobrado, el tope, lo que queda y lo facturado en ARCA", async () => {
    const { texto } = await usar("estado_monotributo");
    for (const parte of ["$ 150.000,00", "categoría C", "$ 200.000,00", "75 %", "quedan $ 50.000,00", "$ 40.000,00"]) expect(texto).toContain(parte);
    expect(texto).toContain("Caja");
  });
  it("sin Facturación no muestra lo facturado; sin tope, lo dice", async () => {
    expect((await usar("estado_monotributo", {}, persona({ role: "STAFF" }, { reports: "VIEW" }))).texto).not.toContain("$ 40.000,00");
    expect((await usar("estado_monotributo", {}, OTRO)).texto).toContain("no está cargado");
  });
});
