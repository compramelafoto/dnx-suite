import { beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** Proveedores y stock contra los servicios de verdad y la base en memoria. */
const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null } }));
vi.mock("@/lib/circuitos/eventos", () => ({ notificarEvento: async () => ({ movido: false }) }));

const { registrador } = await import("./comun");
const { registrarCompras } = await import("./compras");

// 15:00 en Buenos Aires: hoy es 2026-12-28.
const AHORA = new Date("2026-12-28T18:00:00.000Z");
type Persona = Parameters<typeof registrarCompras>[1]["persona"];
const persona = (p: Partial<Persona> = {}, levels: Record<string, string> = { orders: "MANAGE", sales: "MANAGE" }): Persona => {
  const role = p.role ?? "WORKSPACE_OWNER";
  return { userId: 4, workspaceId: "w1", userLabel: "Daniel", role, acceso: { role, levels } as Persona["acceso"], cuentasPropias: [4], vigia: false, catalogo: true, informes: true, ...p };
};
const OTRO = persona({ userId: 9, workspaceId: "w2" });

async function conectar(quien: Persona): Promise<Client> {
  const ctx = { persona: quien, tokenId: "t", ahora: () => AHORA };
  const server = new McpServer({ name: "prueba", version: "1" });
  // Con una de más, el listado existe aunque la persona no tenga ninguna de las nuestras.
  server.registerTool("otra", {}, async () => ({ content: [] }));
  registrarCompras(registrador(server, ctx), ctx);
  const cliente = new Client({ name: "prueba", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), cliente.connect(b)]);
  return cliente;
}
const plano = (t: string) => t.replace(/\u00a0/g, " ");
async function usar(nombre: string, args: Record<string, unknown> = {}, quien = persona()): Promise<{ texto: string; mal: boolean }> {
  const cliente = await conectar(quien);
  const r = (await cliente.callTool({ name: nombre, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  await cliente.close();
  return { texto: plano(r.content.map((c) => c.text).join("\n")), mal: r.isError === true };
}
async function resumir(nombre: string, args: Record<string, unknown>) {
  const r = await usar(nombre, args);
  expect(r.mal, `${nombre}: ${r.texto}`).toBe(false);
  return { resumen: r.texto, si: { ...args, confirmar: true, codigo: /codigo: "([^"]+)"/.exec(r.texto)![1] } };
}
async function confirmado(nombre: string, args: Record<string, unknown>) {
  const { resumen, si } = await resumir(nombre, args);
  const final = await usar(nombre, si);
  expect(final.mal, `${nombre}: ${final.texto}`).toBe(false);
  return { resumen, si, final: final.texto };
}
const cuentas = () => B.datos.fotofficeCuentaPagar;
const registro = () => B.datos.fotofficeConectorRegistro.map((r) => r.herramienta);

beforeEach(() => {
  B.vaciar();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  B.agregar("client", { id: "cli", workspaceId: "w1", kind: "PERSONA", firstName: "Laura", lastName: "Pérez", businessName: null });
  B.agregar("client", { id: "lab", workspaceId: "w1", kind: "EMPRESA", firstName: null, lastName: null, businessName: "Laboratorio Sur" });
  B.agregar("client", { id: "imp", workspaceId: "w1", kind: "EMPRESA", firstName: null, lastName: null, businessName: "Imprenta Norte" });
  B.agregar("client", { id: "ajeno", workspaceId: "w2", kind: "EMPRESA", firstName: null, lastName: null, businessName: "Laboratorio Ajeno" });
  for (const clientId of ["lab", "imp"]) B.agregar("fotofficeContactoPerfil", { workspaceId: "w1", clientId, category: "PROVEEDOR" });
  B.agregar("cashCategory", { id: "rub", workspaceId: "w1", name: "Laboratorio", kind: "EGRESO" });
  B.agregar("cashCategory", { id: "ing", workspaceId: "w1", name: "Bodas", kind: "INGRESO" });
  B.agregar("cashAccount", { id: "caja", workspaceId: "w1", name: "Caja diaria", kind: "EFECTIVO", isDefault: true, order: 0 });
  B.agregar("cashShift", { id: "turno", workspaceId: "w1", accountId: "caja", status: "ABIERTO" });
  B.agregar("workspaceFeatureModule", { workspaceId: "w1", moduleKey: "cash", enabled: true });
  B.agregar("fotofficePedido", { id: "ped", workspaceId: "w1", number: "2026-0001", clientId: "cli", status: "CONFIRMADO", items: [], totals: {}, totalArs: "100000.00" });
  const cuenta = (id: string, d: Record<string, unknown>) =>
    B.agregar("fotofficeCuentaPagar", { id, workspaceId: "w1", pedidoId: "ped", supplierClientId: "lab", concept: "Copias", amountArs: "15000.50", dueDate: new Date("2026-12-20T00:00:00Z"), costCategoryId: "rub", ...d });
  cuenta("vencida", {});
  cuenta("porvenir", { concept: "Álbum", amountArs: "20000.00", dueDate: new Date("2027-01-20T00:00:00Z"), costCategoryId: null });
  cuenta("sinfecha", { concept: "Folletos", supplierClientId: "imp", amountArs: "5000.00", dueDate: null });
  cuenta("pagada", { concept: "Marco", paidAt: AHORA });
  cuenta("deotro", { workspaceId: "w2", supplierClientId: "ajeno", concept: "Secreto" });
});

describe("permisos", () => {
  const nombres = async (quien: Persona) => (await (await conectar(quien)).listTools()).tools.map((t) => t.name).filter((n) => n !== "otra").sort();
  it("los importes piden ver costos además de Pedidos; el stock, gestionar Ventas", async () => {
    expect(await nombres(persona())).toEqual(["deudas_con_proveedores", "registrar_cuenta_a_pagar", "registrar_pago_a_proveedor", "stock_bajo"]);
    expect(await nombres(persona({ role: "STAFF" }, { orders: "MANAGE" }))).toEqual([]);
    expect(await nombres(persona({ role: "STAFF" }, { orders: "VIEW", cash: "VIEW", sales: "VIEW" }))).toEqual(["deudas_con_proveedores"]);
    expect(await nombres(persona({ role: "STAFF" }, { orders: "MANAGE", cash: "VIEW", sales: "MANAGE" }))).toHaveLength(4);
  });
});

describe("deudas con proveedores", () => {
  it("lista lo impago con vencidas y total por proveedor, sin lo de otro estudio", async () => {
    const { texto } = await usar("deudas_con_proveedores");
    expect(texto).toContain("$ 40.000,50");
    expect(texto).toMatch(/Vencidas: 1 por \$ 15\.000,50/);
    expect(texto).toMatch(/Laboratorio Sur[^\n]*\$ 35\.000,50/);
    expect(texto).toMatch(/20\/12\/2026 VENCIDA[^\n]*cuenta_id vencida/);
    expect(texto).toContain("pedido 2026-0001");
    for (const no of ["Marco", "Secreto", "Ajeno"]) expect(texto).not.toContain(no);
    expect((await usar("deudas_con_proveedores", {}, OTRO)).texto).toContain("Secreto");
  });
  it("filtra por proveedor y por vencidas, y avisa el corte", async () => {
    expect((await usar("deudas_con_proveedores", { proveedor: "imprenta" })).texto).not.toContain("Copias");
    expect((await usar("deudas_con_proveedores", { solo_vencidas: true })).texto).not.toContain("Álbum");
    expect((await usar("deudas_con_proveedores", { limite: 1 })).texto).toContain("saltear");
    expect((await usar("deudas_con_proveedores", { proveedor: "zzz" })).texto).toContain("No hay");
  });
});

describe("registrar una cuenta a pagar", () => {
  const NUEVA = { pedido_id: "2026-0001", concepto: "Impresión de libro", importe: 32500.5, proveedor: "laboratorio", vence: "2027-01-15", rubro: "laboratorio" };
  it("la muestra y la carga una sola vez", async () => {
    const { resumen, si, final } = await confirmado("registrar_cuenta_a_pagar", NUEVA);
    for (const parte of ["Impresión de libro", "$ 32.500,50", "Laboratorio Sur", "15/01/2027", "2026-0001"]) expect(resumen).toContain(parte);
    const c = cuentas().find((x) => x.concept === "Impresión de libro")!;
    expect(c).toMatchObject({ workspaceId: "w1", pedidoId: "ped", supplierClientId: "lab", amountArs: "32500.50", costCategoryId: "rub", createdByUserId: 4 });
    expect(final).toContain(`cuenta_id ${c.id}`);
    expect((await usar("registrar_cuenta_a_pagar", si)).mal).toBe(true);
    expect(cuentas().filter((x) => x.concept === "Impresión de libro")).toHaveLength(1);
    expect(registro()).toEqual(["registrar_cuenta_a_pagar"]);
  });
  it("no acepta proveedor, rubro, fecha o pedido que no existen, ni de otro estudio", async () => {
    for (const mal of [{ proveedor: "ajeno" }, { rubro: "bodas" }, { vence: "2027-02-30" }, { pedido_id: "nada" }, { importe: 10.555 }]) expect((await usar("registrar_cuenta_a_pagar", { ...NUEVA, ...mal })).mal, JSON.stringify(mal)).toBe(true);
    expect((await usar("registrar_cuenta_a_pagar", NUEVA, OTRO)).mal).toBe(true);
    B.datos.fotofficePedido[0]!.status = "CANCELADO";
    expect((await usar("registrar_cuenta_a_pagar", NUEVA)).texto).toContain("cancelado");
  });
  it("si el pedido cambia de costos entre el resumen y el «sí», no la carga", async () => {
    const { si } = await resumir("registrar_cuenta_a_pagar", NUEVA);
    B.agregar("fotofficeCuentaPagar", { id: "otra", workspaceId: "w1", pedidoId: "ped", concept: "Otra", amountArs: "1.00" });
    expect((await usar("registrar_cuenta_a_pagar", si)).texto).toContain("algo cambió");
  });
});

describe("registrar un pago a un proveedor", () => {
  const PAGO = { cuenta_id: "vencida", medio: "EFECTIVO" };
  const pagada = () => cuentas().find((c) => c.id === "vencida")!;
  it("muestra cuánto, a quién, de dónde sale y lo que queda, y lo anota una sola vez", async () => {
    const { resumen, si } = await confirmado("registrar_pago_a_proveedor", PAGO);
    for (const parte of ["$ 15.000,50", "Laboratorio Sur", "Caja diaria", "28/12/2026", "$ 35.000,50", "$ 20.000,00"]) expect(resumen).toContain(parte);
    expect(pagada()).toMatchObject({ paidAt: AHORA, paidMethod: "EFECTIVO" });
    expect(B.datos.cashMovement).toMatchObject([{ kind: "EGRESO", accountId: "caja", categoryId: "rub" }]);
    expect((await usar("registrar_pago_a_proveedor", si)).mal).toBe(true);
    expect(B.datos.cashMovement).toHaveLength(1);
    expect(registro()).toEqual(["registrar_pago_a_proveedor"]);
  });
  it("dos «sí» a la vez pagan una sola vez", async () => {
    const { si } = await resumir("registrar_pago_a_proveedor", PAGO);
    await Promise.all([usar("registrar_pago_a_proveedor", si), usar("registrar_pago_a_proveedor", si)]);
    expect(B.datos.cashMovement).toHaveLength(1);
  });
  it("si la cuenta no tiene rubro, lo pide y dice cuáles hay", async () => {
    const sin = { cuenta_id: "porvenir", medio: "EFECTIVO" };
    expect(await usar("registrar_pago_a_proveedor", sin)).toMatchObject({ mal: true, texto: expect.stringContaining("Laboratorio") });
    await confirmado("registrar_pago_a_proveedor", { ...sin, rubro: "Laboratorio" });
  });
  it("no paga lo pagado, lo ajeno, con fecha futura ni sin Caja", async () => {
    expect((await usar("registrar_pago_a_proveedor", { ...PAGO, cuenta_id: "pagada" })).texto).toContain("ya está pagada");
    for (const mal of [{ cuenta_id: "deotro" }, { fecha: "2026-12-29" }]) expect((await usar("registrar_pago_a_proveedor", { ...PAGO, ...mal })).mal).toBe(true);
    B.datos.workspaceFeatureModule[0]!.enabled = false;
    expect((await usar("registrar_pago_a_proveedor", PAGO)).texto).toContain("Caja");
    expect(B.datos.cashMovement).toHaveLength(0);
  });
  it("si cambia el importe entre el resumen y el «sí», no paga", async () => {
    const { si } = await resumir("registrar_pago_a_proveedor", PAGO);
    pagada().amountArs = "99000.00";
    expect((await usar("registrar_pago_a_proveedor", si)).texto).toContain("algo cambió");
    expect(pagada().paidAt ?? null).toBeNull();
  });
});

describe("stock bajo", () => {
  it("lo que falta comprar, con cuánto queda y cuánto pedir", async () => {
    const producto = (id: string, d: Record<string, unknown>) =>
      B.agregar("product", { id, workspaceId: "w1", name: id, isActive: true, tracksStock: true, stockQty: 0, minStockQty: null, supplierName: "Kodak", fotofficeInsumo: null, ...d });
    producto("Papel", { stockQty: 2, minStockQty: 10 });
    producto("Marcos", { stockQty: 50, minStockQty: 10 });
    producto("Ajeno", { workspaceId: "w2", stockQty: -5 });
    const { texto } = await usar("stock_bajo");
    expect(texto).toMatch(/Papel[^\n]*quedan 2[^\n]*mínimo 10[^\n]*pedir 8[^\n]*Kodak/);
    expect(texto).not.toMatch(/Marcos|Ajeno/);
    expect((await usar("stock_bajo", { proveedor: "fuji" })).texto).toContain("No hay");
  });
});
