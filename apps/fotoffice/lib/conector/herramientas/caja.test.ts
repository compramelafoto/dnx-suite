import { beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** Caja contra los servicios de verdad y la base en memoria. */
const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null, PrismaClientKnownRequestError: class extends Error {} } }));
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(), requireAuth: vi.fn() }));
vi.mock("@/lib/workspace", () => ({ resolveActiveWorkspace: vi.fn(), requireActiveWorkspace: vi.fn() }));

const { registrador } = await import("./comun");
const { registrarCaja } = await import("./caja");

// 15:00 en Buenos Aires: hoy es 2026-12-28.
const AHORA = new Date("2026-12-28T18:00:00.000Z");
type Persona = Parameters<typeof registrarCaja>[1]["persona"];
const persona = (p: Partial<Persona> = {}, levels: Record<string, string> = { cash: "MANAGE" }): Persona => {
  const role = p.role ?? "WORKSPACE_OWNER";
  return { userId: 4, workspaceId: "w1", userLabel: "Daniel", role, acceso: { role, levels } as Persona["acceso"], cuentasPropias: [4], vigia: false, catalogo: true, informes: true, ...p };
};
const OTRO = persona({ userId: 9, workspaceId: "w2" });

async function conectar(quien: Persona): Promise<Client> {
  const ctx = { persona: quien, tokenId: "t", ahora: () => AHORA };
  const server = new McpServer({ name: "prueba", version: "1" });
  // Con una de más, el listado existe aunque la persona no tenga ninguna de las nuestras.
  server.registerTool("otra", {}, async () => ({ content: [] }));
  registrarCaja(registrador(server, ctx), ctx);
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

async function resumir(args: Record<string, unknown>) {
  const r = await usar("registrar_movimiento_caja", args);
  expect(r.mal, r.texto).toBe(false);
  return { resumen: r.texto, si: { ...args, confirmar: true, codigo: /codigo: "([^"]+)"/.exec(r.texto)![1] } };
}
const movimientos = () => B.datos.cashMovement;
const nuevos = () => movimientos().filter((m) => m.createdByUserId === 4);
const registro = () => B.datos.fotofficeConectorRegistro.map((r) => r.herramienta);

beforeEach(() => {
  B.vaciar();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const cuenta = (id: string, d: Record<string, unknown>) => B.agregar("cashAccount", { id, workspaceId: "w1", ...d });
  cuenta("mostrador", { name: "Caja diaria", order: 0 });
  cuenta("fuerte", { name: "Caja Fuerte", isVault: true, order: 1 });
  cuenta("mp", { name: "Mercado Pago", kind: "DIGITAL", order: 2 });
  cuenta("vieja", { name: "Caja vieja", isActive: false, order: 3 });
  cuenta("ajena", { workspaceId: "w2", name: "Caja ajena" });
  B.agregar("cashShift", { id: "cerrado", workspaceId: "w1", accountId: "mostrador", status: "CERRADO", openedAt: new Date("2026-12-27T12:00:00Z"), closedAt: new Date("2026-12-27T23:00:00Z"), openingAmountArs: "0.00" });
  B.agregar("cashShift", { id: "abierto", workspaceId: "w1", accountId: "mostrador", openedAt: new Date("2026-12-28T12:00:00Z"), openedByUserId: 5, openingAmountArs: "10000.00" });
  const rubro = (id: string, name: string, kind: string, d = {}) => B.agregar("cashCategory", { id, workspaceId: "w1", name, kind, ...d });
  rubro("ventas", "Ventas", "INGRESO");
  rubro("insumos", "Insumos", "EGRESO");
  rubro("limpieza", "Limpieza", "EGRESO");
  rubro("deotro", "Secreto", "EGRESO", { workspaceId: "w2" });
  const mov = (id: string, d: Record<string, unknown>) =>
    B.agregar("cashMovement", { id, workspaceId: "w1", accountId: "mostrador", kind: "INGRESO", amountArs: "10000.00", occurredAt: new Date("2026-12-10T15:00:00Z"), description: id, account: { name: "Caja diaria" }, category: null, client: null, reversedBy: null, reverses: null, ...d });
  mov("Copias", { categoryId: "ventas", category: { name: "Ventas" }, client: { kind: "PERSONA", firstName: "Laura", lastName: "Pérez", businessName: null } });
  mov("Papel <b>", { kind: "EGRESO", amountArs: "2500.50", categoryId: "insumos", category: { name: "Insumos" } });
  mov("Salida", { kind: "EGRESO", amountArs: "1000.00", transferId: "t1" });
  mov("Entrada", { amountArs: "1000.00", transferId: "t1", accountId: "fuerte", account: { name: "Caja Fuerte" } });
  // Las 22:30 del 30 de noviembre en Buenos Aires: en UTC ya es diciembre.
  mov("Noviembre", { amountArs: "500.00", occurredAt: new Date("2026-12-01T01:30:00Z") });
  mov("Ajeno", { workspaceId: "w2", accountId: "ajena", amountArs: "77777.00" });
});

describe("permisos", () => {
  it("ver pide Ver en Caja; anotar, Gestionar", async () => {
    expect(await nombres(persona())).toEqual(["registrar_movimiento_caja", "ver_caja"]);
    expect(await nombres(persona({ role: "STAFF" }, { cash: "VIEW" }))).toEqual(["ver_caja"]);
    expect(await nombres(persona({ role: "STAFF" }, { orders: "MANAGE", reports: "MANAGE" }))).toEqual([]);
    expect(await nombres(persona({}, {}))).toEqual([]);
  });
});

describe("ver la caja", () => {
  it("da totales sin los pases, por cuenta y por rubro, los movimientos y los saldos de hoy", async () => {
    const { texto } = await usar("ver_caja");
    expect(texto).toContain("Entró $ 10.000,00, salió $ 2.500,50, resultado $ 7.499,50");
    expect(texto).toMatch(/Insumos \(egreso\)[^\n]*\$ 2\.500,50/);
    // Saldos: con los pases y con todo el historial.
    expect(texto).toMatch(/Caja diaria<\/ajeno>: \$ 6\.999,50 · turno abierto desde/);
    expect(texto).toMatch(/Caja Fuerte<\/ajeno>: \$ 1\.000,00/);
    expect(texto).toContain("Total: $ 7.999,50");
    expect(texto).toContain("pase entre cuentas");
    expect(texto).toContain("Pérez, Laura");
    expect(texto).toContain("Papel ‹b›");
    for (const no of ["Noviembre", "77.777", "Ajeno<", "Caja vieja"]) expect(texto).not.toContain(no);
  });
  it("un día empieza y termina en hora argentina", async () => {
    expect((await usar("ver_caja", { desde: "2026-11-30", hasta: "2026-11-30" })).texto).toContain("Noviembre");
  });
  it("filtra por cuenta, rubro y tipo, y los totales acompañan", async () => {
    const porRubro = (await usar("ver_caja", { rubro: "insumos" })).texto;
    expect(porRubro).toContain("Entró $ 0,00, salió $ 2.500,50");
    expect(porRubro).not.toContain("Copias");
    const porCuenta = (await usar("ver_caja", { cuenta: "fuerte" })).texto;
    expect(porCuenta).toContain("Entrada");
    expect(porCuenta).not.toContain("Copias");
    expect((await usar("ver_caja", { tipo: "INGRESO" })).texto).not.toContain("Papel");
    for (const mal of [{ cuenta: "ajena" }, { rubro: "secreto" }, { desde: "2026-02-31" }, { desde: "2026-12-20", hasta: "2026-12-01" }, { desde: "2020-01-01" }]) expect((await usar("ver_caja", mal)).mal, JSON.stringify(mal)).toBe(true);
  });
  it("avisa cuando la lista se corta, sin cambiar los totales", async () => {
    const { texto } = await usar("ver_caja", { limite: 1 });
    expect(texto).toContain("saltear");
    expect(texto).toContain("Entró $ 10.000,00, salió $ 2.500,50");
  });
  it("marca lo anulado", async () => {
    movimientos().find((m) => m.id === "Copias")!.reversedBy = { id: "x" };
    expect((await usar("ver_caja")).texto).toMatch(/Copias[^\n]*ANULADO/);
  });
});

describe("anotar un movimiento", () => {
  const GASTO = { tipo: "EGRESO", importe: 1500.5, cuenta: "caja diaria", rubro: "limpieza", descripcion: "Lavandina" };
  it("lo muestra con el saldo que queda y lo anota una sola vez, en el turno abierto", async () => {
    const { resumen, si } = await resumir(GASTO);
    for (const parte of ["egreso de $ 1.500,50", "Caja diaria", "Limpieza", "Lavandina", "28/12/2026", "de $ 6.999,50 a $ 5.499,00", "arqueo"]) expect(resumen).toContain(parte);
    expect(nuevos()).toHaveLength(0);
    const r = await usar("registrar_movimiento_caja", si);
    expect(r.texto).toContain("Listo");
    expect(nuevos()).toMatchObject([{ workspaceId: "w1", accountId: "mostrador", shiftId: "abierto", kind: "EGRESO", amountArs: "1500.50", categoryId: "limpieza", paymentMethod: "EFECTIVO", description: "Lavandina", sourceModule: "manual", occurredAt: AHORA }]);
    // La respuesta pudo perderse: al repetir el mismo «sí» se entera de que ya quedó, y no lo vuelve a pedir.
    const otra = await usar("registrar_movimiento_caja", si);
    expect(otra.texto).toContain("ya estaba anotado");
    expect(otra.texto).not.toContain("No hice nada");
    expect(nuevos()).toHaveLength(1);
    expect(registro()).toEqual(["registrar_movimiento_caja"]);
  });
  it("dos «sí» a la vez anotan uno solo", async () => {
    const { si } = await resumir(GASTO);
    await Promise.all([usar("registrar_movimiento_caja", si), usar("registrar_movimiento_caja", si)]);
    expect(nuevos()).toHaveLength(1);
  });
  it("si otro pedido con el mismo código ya lo anotó, lo dice y no lo repite", async () => {
    const { si } = await resumir(GASTO);
    const clave = `conector-${String(si.codigo).replace(".", "-")}`;
    const crear = B.tablas.cashMovement.create;
    // La otra corrida entra justo antes de escribir.
    B.tablas.cashMovement.create = async (a) => {
      B.agregarDeOtraTransaccion("cashMovement", { workspaceId: "w1", accountId: "mostrador", kind: "EGRESO", amountArs: "1500.50", occurredAt: AHORA, description: "Lavandina", sourceRef: clave, createdByUserId: 4 });
      return crear(a);
    };
    const r = await usar("registrar_movimiento_caja", si);
    B.tablas.cashMovement.create = crear;
    expect(r.texto).toContain("ya estaba anotado");
    expect(nuevos()).toHaveLength(1);
    expect(registro()).toEqual([]);
  });
  it("si el saldo cambió después del resumen, no anota nada", async () => {
    const { si } = await resumir(GASTO);
    B.agregar("cashMovement", { workspaceId: "w1", accountId: "mostrador", kind: "INGRESO", amountArs: "1.00", occurredAt: AHORA, description: "otro" });
    expect((await usar("registrar_movimiento_caja", si)).texto).toContain("algo cambió");
    expect(nuevos()).toHaveLength(0);
  });
  it("si cerraron la caja después del resumen, no anota nada", async () => {
    const { si } = await resumir(GASTO);
    Object.assign(B.datos.cashShift.find((s) => s.id === "abierto")!, { status: "CERRADO", closedAt: AHORA });
    expect((await usar("registrar_movimiento_caja", si)).mal).toBe(true);
    expect(nuevos()).toHaveLength(0);
  });
  it("no anota nada con fecha anterior a un arqueo, ni del futuro", async () => {
    // El 26 ya se contó en el turno cerrado del 27; el 28 a las 8, en la apertura de las 9.
    for (const cuando of [{ fecha: "2026-12-26" }, { fecha: "2026-12-28", hora: "08:00" }]) expect((await usar("registrar_movimiento_caja", { ...GASTO, ...cuando })).texto).toContain("arqueo");
    for (const cuando of [{ fecha: "2026-12-29" }, { fecha: "2026-12-28", hora: "15:01" }, { fecha: "2026-02-31" }, { hora: "10:00" }]) expect((await usar("registrar_movimiento_caja", { ...GASTO, ...cuando })).mal, JSON.stringify(cuando)).toBe(true);
    await resumir({ ...GASTO, fecha: "2026-12-28", hora: "10:00" });
    // Una cuenta digital no se arquea.
    await resumir({ ...GASTO, cuenta: "mercado", medio: "TRANSFERENCIA", fecha: "2026-12-01" });
    // La caja fuerte se cuenta sin turno.
    await resumir({ ...GASTO, cuenta: "fuerte", fecha: "2026-12-20" });
    B.agregar("cashCount", { workspaceId: "w1", accountId: "fuerte", createdAt: new Date("2026-12-21T15:00:00Z"), countedAmountArs: "0", expectedAmountArs: null, differenceArs: null, floatAmountArs: "0", toVaultAmountArs: "0" });
    expect((await usar("registrar_movimiento_caja", { ...GASTO, cuenta: "fuerte", fecha: "2026-12-20" })).texto).toContain("arqueo");
  });
  it("no acepta cuentas dadas de baja o de otro estudio, ni rubros del otro lado", async () => {
    for (const mal of [{ cuenta: "caja vieja" }, { cuenta: "ajena" }, { rubro: "ventas" }, { rubro: "secreto" }, { hacia: "fuerte" }, { cuenta: "mercado" }, { importe: 1.555 }, { descripcion: undefined }]) expect((await usar("registrar_movimiento_caja", { ...GASTO, ...mal })).mal, JSON.stringify(mal)).toBe(true);
    expect((await usar("registrar_movimiento_caja", GASTO, OTRO)).mal).toBe(true);
  });
  it("avisa si ya hay uno parecido y si la cuenta queda en negativo", async () => {
    B.agregar("cashMovement", { workspaceId: "w1", accountId: "mp", kind: "EGRESO", amountArs: "1500.50", occurredAt: AHORA, description: "Pago del pedido", sourceModule: "pedidos-pagos", sourceRef: "c1", reversedBy: null });
    expect((await resumir(GASTO)).resumen).toMatch(/OJO[^]*Pago del pedido/);
    expect((await resumir({ ...GASTO, importe: 9000 })).resumen).toContain("negativo");
  });
});

describe("anotar un pase entre cuentas", () => {
  const PASE = { tipo: "PASE", importe: 5000, cuenta: "caja diaria", hacia: "fuerte" };
  const saldo = (id: string) => movimientos().filter((m) => m.accountId === id).reduce((s, m) => s + (m.kind === "INGRESO" ? 1 : -1) * Number(m.amountArs), 0);
  it("mueve el saldo de una a otra, una sola vez, y la salida entra en el arqueo", async () => {
    const { resumen, si } = await resumir(PASE);
    for (const parte of ["pase de $ 5.000,00", "de $ 6.999,50 a $ 1.999,50", "de $ 1.000,00 a $ 6.000,00"]) expect(resumen).toContain(parte);
    expect((await usar("registrar_movimiento_caja", si)).texto).toContain("Listo");
    expect(B.datos.cashTransfer).toHaveLength(1);
    expect(nuevos()).toMatchObject([{ kind: "EGRESO", accountId: "mostrador", shiftId: "abierto" }, { kind: "INGRESO", accountId: "fuerte", shiftId: null }]);
    expect([saldo("mostrador"), saldo("fuerte")]).toEqual([1999.5, 6000]);
    expect((await usar("registrar_movimiento_caja", si)).texto).toContain("ya estaba anotado");
    expect(B.datos.cashTransfer).toHaveLength(1);
  });
  it("no pasa más de lo que hay, ni a la misma cuenta, ni sin destino, ni con rubro", async () => {
    for (const mal of [{ importe: 7000 }, { hacia: "caja diaria" }, { hacia: undefined }, { rubro: "limpieza" }, { medio: "OTRO" }, { hacia: "ajena" }]) expect((await usar("registrar_movimiento_caja", { ...PASE, ...mal })).mal, JSON.stringify(mal)).toBe(true);
    expect(B.datos.cashTransfer).toHaveLength(0);
  });
});
