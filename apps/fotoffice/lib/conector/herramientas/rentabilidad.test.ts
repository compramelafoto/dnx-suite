import { beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** Rentabilidad desde el conector: los informes y los costos de verdad, sobre la base en memoria. */
const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
type Renglon = Record<string, unknown> & { sale: { workspaceId: string; status: string; occurredAt: Date } };
/** La base en memoria no filtra por la venta de cada renglón: se resuelve acá, con el mismo criterio. */
const V = vi.hoisted(() => ({ renglones: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => {
  const saleItem = {
    findMany: async (a: { where: { sale: { workspaceId: string; status: string; occurredAt: { gte: Date; lte?: Date; lt?: Date } } } }) => {
      const s = a.where.sale;
      return (V.renglones as Renglon[]).filter((r) => r.sale.workspaceId === s.workspaceId && r.sale.status === s.status && r.sale.occurredAt >= s.occurredAt.gte
        && (!s.occurredAt.lte || r.sale.occurredAt <= s.occurredAt.lte) && (!s.occurredAt.lt || r.sale.occurredAt < s.occurredAt.lt));
    },
  };
  const prisma = new Proxy(B.prisma as object, { get: (t, k) => (k === "saleItem" ? saleItem : k === "fotofficeReglaPrecios" ? { findUnique: async () => null } : Reflect.get(t, k)) });
  return { prisma, Prisma: { JsonNull: null } };
});

const { registrarRentabilidad } = await import("./rentabilidad");
const { registrador } = await import("./comun");
type Ctx = Parameters<typeof registrarRentabilidad>[1];
type Persona = Ctx["persona"];

const AHORA = new Date("2026-12-30T15:00:00.000Z");
const persona = (mas: Partial<Persona> = {}, levels: Record<string, string> = { reports: "VIEW", sales: "MANAGE", orders: "VIEW" }): Persona => ({
  userId: 7, workspaceId: "w1", userLabel: "Sabi", role: "STAFF", acceso: { role: "STAFF", levels } as Persona["acceso"],
  cuentasPropias: [7], vigia: false, catalogo: true, informes: true, ...mas,
});
async function conectar(quien: Persona) {
  const server = new McpServer({ name: "prueba", version: "1" }, { capabilities: { tools: {} } });
  const ctx: Ctx = { persona: quien, tokenId: "t", ahora: () => AHORA };
  registrarRentabilidad(registrador(server, ctx), ctx);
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

const evento = (id: string, fecha: string, totalArs: string, mas: Record<string, unknown> = {}) =>
  B.agregar("fotofficePedido", { id, workspaceId: "w1", number: `P-${id}`, clientId: "c1", client: { firstName: "Ana", lastName: "Gómez", businessName: null }, status: "CONFIRMADO", totalArs, items: [], eventDate: new Date(`${fecha}T00:00:00.000Z`), eventLabel: `Boda ${id}`, ...mas });
const costo = (id: string, pedidoId: string, amountArs: string, mas: Record<string, unknown> = {}) => B.agregar("fotofficeCuentaPagar", { id, workspaceId: "w1", pedidoId, concept: `Costo ${id}`, amountArs, ...mas });
const producto = (id: string, priceArs: string, costArs: string | null, mas: Record<string, unknown> = {}) =>
  B.agregar("product", { id, workspaceId: "w1", name: `Producto ${id}`, priceArs, costArs, marginPct: null, costUpdatedAt: null, updatedAt: AHORA, ...mas });
const item = (productId: string | null, cantidad: number, precioUnitario: number, mas: Record<string, unknown> = {}) => ({ id: `i-${productId}-${precioUnitario}`, productId, nombre: `Producto ${productId}`, descripcion: null, cantidad, precioUnitario, descuento: null, modoPrecio: "LISTA", calculo: null, seccion: null, opcional: false, ...mas });
const venta = (productId: string, fecha: string, qty: number, precio: number, unitCostArs: string | null, mas: Record<string, unknown> = {}, ws = "w1") =>
  V.renglones.push({ productId, description: `Producto ${productId}`, qty, unitPriceArs: String(precio), lineTotalArs: String(precio * qty), unitCostArs, variantId: null, priceWasOverridden: false, sale: { workspaceId: ws, status: "COMPLETADA", occurredAt: new Date(`${fecha}T15:00:00.000Z`) }, ...mas });

beforeEach(() => {
  B.vaciar();
  V.renglones.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("permisos", () => {
  const nombres = async (p: Persona) => (await (await conectar(p)).listTools().catch(() => ({ tools: [] }))).tools.map((t) => t.name);
  it("los eventos piden Informes; los productos, el permiso del catálogo", async () => {
    expect(await nombres(persona())).toEqual(["ganancia_por_evento", "ganancia_por_producto", "precios_viejos"]);
    expect(await nombres(persona({ catalogo: false }))).toEqual(["ganancia_por_evento"]);
    expect(await nombres(persona({ informes: false }))).toEqual(["ganancia_por_producto", "precios_viejos"]);
    expect(await nombres(persona({}, { sales: "VIEW", orders: "MANAGE" }))).toEqual([]);
  });
});

describe("ganancia_por_evento", () => {
  beforeEach(() => {
    evento("a", "2026-12-05", "500000.00");
    evento("b", "2026-12-20", "300000.00");
    evento("c", "2026-11-20", "900000.00");
    evento("mostrador", "2026-12-10", "10000.00", { eventLabel: "Entrega" });
    evento("cancelada", "2026-12-11", "70000.00", { status: "CANCELADO" });
    evento("ajeno", "2026-12-12", "80000.00", { workspaceId: "w2" });
    costo("k1", "a", "120000.00", { paidAt: AHORA });
    costo("k2", "a", "80000.00");
  });
  it("vendido, costos y resultado del período, sin mostrador, cancelados ni otro estudio", async () => {
    const t = await bien("ganancia_por_evento");
    expect(t).toContain("2 eventos");
    expect(t).toMatch(/vendido \$ 800\.000, costos \$ 200\.000, ganancia prevista \$ 600\.000 \(75 % de lo vendido\)/);
    expect(renglonDe(t, "Boda a")).toMatch(/\$ 500\.000.*\$ 200\.000.*\$ 300\.000 \(60 %\)/);
    expect(renglonDe(t, "Boda b")).toContain("sin costos cargados");
    expect(t).toContain("1 no tiene ningún costo cargado");
    expect(t).toContain("no incluyen el costo de catálogo");
    for (const x of ["Entrega", "Boda c", "Boda cancelada", "Boda ajeno"]) expect(t).not.toContain(x);
  });
  it("otro período, varios meses, orden y búsqueda", async () => {
    expect(await bien("ganancia_por_evento", { periodo: "mes-pasado" })).toContain("Boda c");
    const t = await bien("ganancia_por_evento", { periodo: "2026-11..2026-12" });
    expect(t).toContain("3 eventos");
    expect(t.indexOf("Boda c")).toBeLessThan(t.indexOf("Boda a"));
    const uno = await bien("ganancia_por_evento", { texto: "p-a" });
    expect(uno).toContain("Costo k1");
    expect(uno).toContain("1 evento.");
  });
  it("sin eventos lo dice; sin Pedidos no da el pedido_id", async () => {
    expect(await bien("ganancia_por_evento", { periodo: "2026-01..2026-01" })).toContain("No hay eventos");
    expect(await bien("ganancia_por_evento")).toContain("pedido_id a");
    expect(await bien("ganancia_por_evento", {}, persona({}, { reports: "VIEW" }))).not.toContain("pedido_id");
  });
});

describe("ganancia_por_producto", () => {
  beforeEach(() => {
    producto("p1", "3000.00", "1000.00");
    producto("p2", "1200.00", "1000.00");
    producto("p3", "5000.00", null);
    producto("srv", "100000.00", null, { kind: "SERVICIO" });
    producto("ins", "10.00", "10.00", { kind: "INSUMO" });
    producto("baja", "10.00", "1.00", { isActive: false });
    producto("aj", "10.00", "1.00", { workspaceId: "w2" });
    B.agregar("fotofficeCostoPlantilla", { workspaceId: "w1", productId: "srv", concept: "Asistente", amountArs: "40000.00" });
  });
  it("margen del catálogo; el costo que falta no cuenta como cero", async () => {
    const t = await bien("ganancia_por_producto");
    expect(renglonDe(t, "Producto p1")).toMatch(/\$ 3\.000,00.*\$ 1\.000,00.*\$ 2\.000,00.*200 %/);
    expect(renglonDe(t, "Producto srv")).toMatch(/\$ 60\.000,00.*150 %/);
    expect(renglonDe(t, "Producto p3")).toContain("sin costo cargado");
    expect(t).toContain("1 no tiene costo cargado");
    for (const x of ["ins", "baja", "aj"]) expect(t).not.toContain(`Producto ${x}`);
    const menor = await bien("ganancia_por_producto", { orden: "menor" });
    expect(menor.indexOf("Producto p2")).toBeLessThan(menor.indexOf("Producto p1"));
  });
  it("lo vendido en un período: mostrador con el costo de entonces y pedidos con el de hoy", async () => {
    venta("p1", "2026-12-03", 2, 3000, "500.00");
    venta("p1", "2026-10-03", 9, 3000, "500.00");
    venta("p1", "2026-12-03", 9, 3000, "500.00", {}, "w2");
    evento("x", "2026-12-20", "13000.00", { createdAt: AHORA, items: [item("p1", 1, 3000), item("p3", 2, 5000), item("p2", 5, 1200, { opcional: true })] });
    const t = await bien("ganancia_por_producto", { periodo: "este-mes" });
    // 2 × 3000 + 3000 vendidos; 2 × 500 + 1000 de costo.
    expect(renglonDe(t, "Producto p1")).toMatch(/3 unidades.*\$ 9\.000,00.*\$ 2\.000,00.*\$ 7\.000,00/);
    expect(renglonDe(t, "Producto p3")).toContain("sin costo cargado");
    expect(renglonDe(t, "Producto p2")).toBe("");
    expect(t).toMatch(/Vendido \$ 19\.000,00/);
    expect(t).toContain("descuentos generales del mostrador");
    expect(await bien("ganancia_por_producto", { periodo: "2026-01..2026-01" })).toContain("No se vendió");
  });
});

describe("precios_viejos", () => {
  it("bajo el costo, margen bajo, costo que subió con el mismo precio y precios sin tocar", async () => {
    producto("pierde", "900.00", "1000.00");
    producto("justo", "1100.00", "1000.00");
    producto("meta", "2000.00", "1000.00", { marginPct: "170.00" });
    producto("subio", "3000.00", "1000.00", { costUpdatedAt: new Date("2026-11-15T15:00:00.000Z") });
    venta("subio", "2026-10-01", 1, 3000, "500.00");
    producto("quieto", "3000.00", "1000.00", { updatedAt: new Date("2025-06-01T15:00:00.000Z") });
    producto("vendido", "3000.00", "1000.00");
    venta("vendido", "2026-02-01", 1, 3000, "1000.00");
    producto("alDia", "3000.00", "1000.00");
    venta("alDia", "2026-02-01", 1, 2500, "1000.00");
    producto("aj", "1.00", "1000.00", { workspaceId: "w2" });
    const t = await bien("precios_viejos");
    expect(renglonDe(t, "Producto pierde")).toContain("por debajo de su costo");
    expect(renglonDe(t, "Producto justo")).toContain("margen bajo");
    expect(renglonDe(t, "Producto meta")).toMatch(/170 %.*\$ 2\.700,00/);
    expect(renglonDe(t, "Producto subio")).toMatch(/el costo cambió el 15\/11\/2026/);
    expect(renglonDe(t, "Producto quieto")).toContain("01/06/2025");
    expect(renglonDe(t, "Producto vendido")).toContain("01/02/2026");
    expect(renglonDe(t, "Producto alDia")).toBe("");
    expect(t).not.toContain("Producto aj");
    expect(t.indexOf("Producto pierde")).toBeLessThan(t.indexOf("Producto justo"));
    expect(t).toContain("no guarda la fecha");
  });
  it("si está todo bien, lo dice y avisa los que no tienen costo", async () => {
    producto("ok", "3000.00", "1000.00");
    producto("nada", "3000.00", null);
    const t = await bien("precios_viejos");
    expect(t).toContain("No encontré");
    expect(t).toContain("1 no tiene costo cargado");
  });
});
