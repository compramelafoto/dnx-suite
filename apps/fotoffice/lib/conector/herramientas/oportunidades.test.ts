import { beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** Oportunidades desde el conector, sobre la base en memoria. */
const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
type Venta = { workspaceId: string; clientId: string | null; status: string; occurredAt: Date };
type Baja = { workspaceId: string; email: string };
const X = vi.hoisted(() => ({ ventas: [] as unknown[], bajas: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => {
  // Las dos tablas que la base en memoria no tiene.
  const extra: Record<string, unknown> = {
    sale: {
      findMany: async (a: { where: { workspaceId: string; status: string; occurredAt: { gte: Date } } }) =>
        (X.ventas as Venta[]).filter((v) => v.workspaceId === a.where.workspaceId && v.status === a.where.status && v.clientId !== null && v.occurredAt >= a.where.occurredAt.gte),
    },
    fotofficeEmailOptOut: {
      findMany: async (a: { where: { workspaceId: string; email: { in: string[] } } }) => (X.bajas as Baja[]).filter((v) => v.workspaceId === a.where.workspaceId && a.where.email.in.includes(v.email)),
    },
  };
  return { prisma: new Proxy(B.prisma as object, { get: (t, k) => extra[k as string] ?? Reflect.get(t, k) }), Prisma: { JsonNull: null } };
});

const { registrarOportunidades } = await import("./oportunidades");
const { registrador } = await import("./comun");
type Ctx = Parameters<typeof registrarOportunidades>[1];
type Persona = Ctx["persona"];

const AHORA = new Date("2026-12-30T15:00:00.000Z");
const dia = (d: string) => new Date(`${d}T00:00:00.000Z`);
const TODO = { clients: "VIEW", orders: "VIEW", quotes: "VIEW" };
const persona = (levels: Record<string, string> = TODO): Persona => ({
  userId: 7, workspaceId: "w1", userLabel: "Sabi", role: "STAFF", acceso: { role: "STAFF", levels } as Persona["acceso"],
  cuentasPropias: [7], vigia: false, catalogo: false, informes: false,
});
async function conectar(quien: Persona) {
  const server = new McpServer({ name: "prueba", version: "1" }, { capabilities: { tools: {} } });
  const ctx: Ctx = { persona: quien, tokenId: "t", ahora: () => AHORA };
  registrarOportunidades(registrador(server, ctx), ctx);
  const cliente = new Client({ name: "prueba", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), cliente.connect(b)]);
  return cliente;
}
async function bien(nombre: string, args: Record<string, unknown> = {}, quien = persona()): Promise<string> {
  const cliente = await conectar(quien);
  const r = (await cliente.callTool({ name: nombre, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  await cliente.close();
  const texto = r.content.map((c) => c.text).join("\n").replace(/\u00a0/g, " ");
  expect(r.isError, texto).toBeFalsy();
  return texto;
}
const renglonDe = (texto: string, que: string) => texto.split("\n").find((l) => l.startsWith("- ") && l.includes(que)) ?? "";

const cliente = (id: string, mas: Record<string, unknown> = {}) =>
  B.agregar("client", { id, workspaceId: "w1", kind: "PERSONA", firstName: `Cliente ${id}`, lastName: null, businessName: null, status: "ACTIVO", phone: "3415550000", email: `${id}@x.com`, consentsMarketing: false, ...mas });
const pedido = (id: string, clientId: string, creado: string, totalArs = "100000.00", mas: Record<string, unknown> = {}) =>
  B.agregar("fotofficePedido", { id, workspaceId: "w1", number: `P-${id}`, clientId, status: "COMPLETADO", totalArs, items: [], createdAt: new Date(`${creado}T15:00:00.000Z`), ...mas });

beforeEach(() => {
  B.vaciar();
  X.ventas.length = 0;
  X.bajas.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("permisos", () => {
  it("cada herramienta pide Ver en sus módulos", async () => {
    const nombres = async (l: Record<string, string>) => (await (await conectar(persona(l))).listTools().catch(() => ({ tools: [] }))).tools.map((t) => t.name);
    expect(await nombres(TODO)).toEqual(["clientes_para_reactivar", "presupuestos_sin_respuesta"]);
    expect(await nombres({ clients: "VIEW" })).toEqual([]);
    expect(await nombres({ orders: "VIEW" })).toEqual([]);
    expect(await nombres({ quotes: "VIEW" })).toEqual(["presupuestos_sin_respuesta"]);
  });
});

describe("clientes_para_reactivar", () => {
  it("los que compraron hace entre uno y tres años, primero los que más gastaron", async () => {
    cliente("poco");
    pedido("1", "poco", "2025-06-01", "50000.00", { eventLabel: "Sesión familiar", eventDate: dia("2025-06-10") });
    cliente("mucho");
    pedido("2", "mucho", "2024-06-01", "900000.00");
    // Traído del otro sistema: el total está en las cuotas.
    cliente("alboom");
    pedido("3", "alboom", "2025-03-01", "0.00");
    B.agregar("fotofficePedidoCuota", { id: "q1", workspaceId: "w1", pedidoId: "3", position: 1, dueDate: dia("2025-03-01"), amountArs: "300000.00" });
    cliente("reciente");
    pedido("4", "reciente", "2026-10-01");
    cliente("viejo");
    pedido("5", "viejo", "2019-10-01");
    cliente("futuro");
    pedido("6", "futuro", "2025-06-01", "10.00", { eventDate: dia("2027-03-01") });
    cliente("cancelo");
    pedido("7", "cancelo", "2025-06-01", "10.00", { status: "CANCELADO" });
    cliente("ajeno", { workspaceId: "w2" });
    pedido("8", "ajeno", "2025-06-01", "10.00", { workspaceId: "w2" });
    const t = await bien("clientes_para_reactivar");
    expect(t).toContain("3 clientes");
    expect(t.indexOf("Cliente mucho")).toBeLessThan(t.indexOf("Cliente alboom"));
    expect(t.indexOf("Cliente alboom")).toBeLessThan(t.indexOf("Cliente poco"));
    expect(renglonDe(t, "Cliente alboom")).toContain("$ 300.000");
    expect(renglonDe(t, "Cliente poco")).toMatch(/10\/06\/2025.*Sesión familiar.*3415550000/);
    for (const x of ["reciente", "viejo", "futuro", "cancelo", "ajeno"]) expect(t).not.toContain(`Cliente ${x}`);
    expect(await bien("clientes_para_reactivar", { sin_volver_desde_meses: 60, hasta_meses: 120 })).toContain("Cliente viejo");
  });
  it("deja afuera a quien ya volvió, a los dados de baja, a proveedores y a quien no tiene cómo contactar", async () => {
    for (const c of ["mostrador", "consulta", "proveedor", "sirve"]) cliente(c);
    cliente("baja", { status: "INACTIVO" });
    cliente("mudo", { phone: null, email: null });
    cliente("celular", { phone: null, email: null });
    for (const [i, c] of ["mostrador", "consulta", "proveedor", "sirve", "baja", "mudo", "celular"].entries()) pedido(String(i), c, "2025-06-01");
    X.ventas.push({ workspaceId: "w1", clientId: "mostrador", status: "COMPLETADA", occurredAt: new Date("2026-11-01T15:00:00.000Z") });
    B.agregar("serviceSalesLead", { id: "l1", workspaceId: "w1", name: "x", eventType: "OTRO", createdAt: new Date("2026-12-01T15:00:00.000Z") });
    B.agregar("fotofficeConsulta", { id: "k1", workspaceId: "w1", leadId: "l1", clientId: "consulta", categoryId: "cat" });
    B.agregar("fotofficeContactoPerfil", { workspaceId: "w1", clientId: "proveedor", category: "PROVEEDOR" });
    B.agregar("fotofficeContactoPerfil", { workspaceId: "w1", clientId: "celular", mobile: "3416660000" });
    X.bajas.push({ workspaceId: "w1", email: "sirve@x.com", topic: "all" });
    const t = await bien("clientes_para_reactivar");
    expect(t).toContain("2 clientes");
    expect(renglonDe(t, "Cliente sirve")).toContain("pidió no recibir correos");
    expect(renglonDe(t, "Cliente celular")).toContain("3416660000");
    expect(t).toMatch(/1 [^\n]*sin teléfono ni correo/);
  });
  it("con una fecha cercana: cumpleaños, aniversario de boda y años de los XV, también si cruza el año", async () => {
    cliente("cumple");
    pedido("1", "cumple", "2025-02-01");
    B.agregar("fotofficeContactoPerfil", { workspaceId: "w1", clientId: "cumple", birthday: dia("1990-01-15") });
    cliente("lejos");
    pedido("2", "lejos", "2025-02-01");
    B.agregar("fotofficeContactoPerfil", { workspaceId: "w1", clientId: "lejos", birthday: dia("1990-07-15") });
    cliente("boda");
    pedido("3", "boda", "2024-06-01", "1.00", { eventLabel: "Boda Naty y David", eventDate: dia("2025-01-10") });
    cliente("xv");
    pedido("4", "xv", "2024-06-01", "1.00", { eventLabel: "XV de Uma", eventDate: dia("2024-12-31") });
    const t = await bien("clientes_para_reactivar", { motivo: "fecha_cercana" });
    expect(t).toContain("3 fechas");
    expect(renglonDe(t, "Cliente cumple")).toMatch(/15\/01\/2027.*cumple años/);
    expect(renglonDe(t, "Cliente boda")).toMatch(/10\/01\/2027.*2 años de casados/);
    expect(renglonDe(t, "Cliente xv")).toMatch(/31\/12\/2026.*17 años/);
    expect(t.indexOf("Cliente xv")).toBeLessThan(t.indexOf("Cliente boda"));
    expect(t).not.toContain("Cliente lejos");
  });
  it("sin nadie, lo dice", async () => {
    expect(await bien("clientes_para_reactivar")).toContain("No encontré clientes");
  });
});

const presupuesto = (id: string, mas: Record<string, unknown> = {}, version: Record<string, unknown> = {}, lead: Record<string, unknown> = {}) => {
  B.agregar("serviceSalesLead", { id: `l-${id}`, workspaceId: "w1", name: "x", eventType: "BODA", status: "QUOTED", ...lead });
  B.agregar("fotofficePresupuesto", { id, workspaceId: "w1", consultaLeadId: `l-${id}`, clientId: "c1", status: "ENVIADO", currentVersionId: `v-${id}`, validUntil: dia("2027-01-10"), ...mas });
  B.agregar("fotofficePresupuestoVersion", { id: `v-${id}`, workspaceId: "w1", presupuestoId: id, number: 1, items: [], totals: { total: 200000 }, sentAt: new Date("2026-12-20T15:00:00.000Z"), ...version });
};

describe("presupuestos_sin_respuesta", () => {
  beforeEach(() => cliente("c1"));
  it("enviados o vistos, los que vencen antes primero, con el importe de cuánto a cuánto", async () => {
    presupuesto("tarde");
    const opcion = (id: string, total: number) => ({ id, nombre: id, descripcion: null, masElegida: false, totales: { total, renglones: {} } });
    presupuesto("pronto", { status: "VISTO", validUntil: dia("2026-12-31") }, { totals: { total: 750000, alternativas: [opcion("a", 750000), opcion("b", 900000)] } });
    B.agregar("fotofficePresupuestoVista", { id: "x1", workspaceId: "w1", versionId: "v-pronto", viewedAt: new Date("2026-12-21T15:00:00.000Z") });
    presupuesto("sinfecha", { validUntil: null });
    presupuesto("aceptado", { status: "ACEPTADO" });
    presupuesto("borrador", { status: "BORRADOR" }, { sentAt: null });
    presupuesto("perdido", {}, {}, { status: "LOST" });
    presupuesto("paso", {}, {}, { eventDate: new Date("2026-12-25T15:00:00.000Z") });
    presupuesto("viejo", { validUntil: null }, { sentAt: new Date("2025-01-20T15:00:00.000Z") });
    presupuesto("vencido", { validUntil: dia("2026-12-28") });
    presupuesto("ajeno", { workspaceId: "w2" }, { workspaceId: "w2" });
    const t = await bien("presupuestos_sin_respuesta");
    expect(t).toContain("3 presupuestos");
    const lugar = (id: string) => t.indexOf(`presupuesto_id ${id}`);
    expect(lugar("pronto")).toBeGreaterThan(0);
    expect(lugar("pronto")).toBeLessThan(lugar("tarde"));
    expect(lugar("tarde")).toBeLessThan(lugar("sinfecha"));
    expect(renglonDe(t, "presupuesto_id pronto")).toMatch(/2 opciones, de \$ 750\.000.* a \$ 900\.000.*vence mañana.*lo vio/);
    expect(renglonDe(t, "presupuesto_id tarde")).toContain("no figura que lo haya abierto");
    expect(renglonDe(t, "presupuesto_id tarde")).toContain("3415550000");
    for (const x of ["aceptado", "borrador", "perdido", "paso", "viejo", "vencido", "ajeno"]) expect(t).not.toContain(`presupuesto_id ${x}`);
    expect(t).toContain("1 ya venció");
  });
  it("con los vencidos, al final; el período se elige; sin Clientes no sale el teléfono", async () => {
    presupuesto("vigente");
    presupuesto("vencido", { status: "VENCIDO", validUntil: dia("2026-12-28") });
    presupuesto("viejo", { validUntil: null }, { sentAt: new Date("2026-08-01T15:00:00.000Z") });
    const t = await bien("presupuestos_sin_respuesta", { incluir_vencidos: true });
    expect(t.indexOf("presupuesto_id vigente")).toBeLessThan(t.indexOf("presupuesto_id vencido"));
    expect(renglonDe(t, "presupuesto_id vencido")).toContain("venció el 28/12/2026");
    expect(await bien("presupuestos_sin_respuesta", { dias: 365 })).toContain("presupuesto_id viejo");
    expect(await bien("presupuestos_sin_respuesta", {}, persona({ quotes: "VIEW" }))).not.toContain("3415550000");
  });
  it("sin ninguno, lo dice", async () => {
    expect(await bien("presupuestos_sin_respuesta")).toContain("No hay presupuestos");
  });
});
