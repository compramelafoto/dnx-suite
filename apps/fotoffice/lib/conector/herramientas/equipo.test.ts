import { beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** El equipo y las comisiones contra los servicios de verdad y la base en memoria. */
const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null, PrismaClientKnownRequestError: class extends Error {} } }));
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(), requireAuth: vi.fn() }));
vi.mock("@/lib/workspace", () => ({ resolveActiveWorkspace: vi.fn(), requireActiveWorkspace: vi.fn() }));
const NIVELES = { equipo: "MANAGE", sales: "MANAGE" };

const { registrador } = await import("./comun");
const { registrarEquipo } = await import("./equipo");

// 15:00 en Buenos Aires: hoy es 2026-12-28 (lunes).
const AHORA = new Date("2026-12-28T18:00:00.000Z");
type Persona = Parameters<typeof registrarEquipo>[1]["persona"];
const persona = (p: Partial<Persona> = {}, levels: Record<string, string> = NIVELES): Persona => {
  const role = p.role ?? "WORKSPACE_OWNER";
  return { userId: 4, workspaceId: "w1", userLabel: "Daniel", role, acceso: { role, levels } as Persona["acceso"], cuentasPropias: [4], vigia: false, catalogo: true, informes: true, ...p };
};

async function conectar(quien: Persona): Promise<Client> {
  const ctx = { persona: quien, tokenId: "t", ahora: () => AHORA };
  const server = new McpServer({ name: "prueba", version: "1" });
  // Con una de más, el listado existe aunque la persona no tenga ninguna de las nuestras.
  server.registerTool("otra", {}, async () => ({ content: [] }));
  registrarEquipo(registrador(server, ctx), ctx);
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

/** La base en memoria no conoce `some`: se saca del filtro y se aplica acá, a mano, sobre el resultado. */
function sinSome(tabla: "fotofficePedido" | "fotofficePrintOrder" | "sale", relacion: string, cumple: (fila: Record<string, unknown>) => boolean) {
  const real = B.tablas[tabla].findMany;
  B.tablas[tabla].findMany = async (a = {}) => {
    const { [relacion]: filtro, ...where } = a.where ?? {};
    if (filtro === undefined) return real(a);
    const ids = B.datos[tabla].filter(cumple).map((f) => f.id);
    return real({ ...a, where: { AND: [where, { id: { in: ids } }] } });
  };
}

sinSome("sale", "items", (f) => (f.items as unknown[]).length > 0);

// Sabina: vende, no administra. En su nivel, Equipo siempre es NONE.
const SABI = persona({ userId: 5, role: "STAFF", userLabel: "Sabina", cuentasPropias: [5] }, { sales: "MANAGE", equipo: "NONE" });
const OTRO = persona({ userId: 9, workspaceId: "w2" });
const D = (s: string) => new Date(s);

beforeEach(() => {
  B.vaciar();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  B.agregar("workspaceFeatureModule", { workspaceId: "w1", moduleKey: "equipo", enabled: true });
  B.agregar("workspaceFeatureModule", { workspaceId: "w2", moduleKey: "equipo", enabled: true });
  const miembro = (workspaceId: string, userId: number, role: string, name: string) => {
    if (!B.datos.user.some((u) => u.id === userId)) B.agregar("user", { id: userId, name, email: `${name.toLowerCase()}@x.com` });
    B.agregar("workspaceMembership", { id: `m${workspaceId}${userId}`, workspaceId, userId, role, createdAt: D(`2026-01-0${userId}T00:00:00Z`), user: { id: userId, name, email: `${name.toLowerCase()}@x.com` } });
  };
  miembro("w1", 4, "WORKSPACE_OWNER", "Daniel");
  miembro("w1", 5, "STAFF", "Sabina");
  miembro("w1", 6, "STAFF", "Camila");
  miembro("w2", 9, "WORKSPACE_OWNER", "Intruso");
  B.agregar("fotofficeEquipoFicha", {
    id: "f5", membershipId: "mw15", workspaceId: "w1", userId: 5, apodo: "Sabi", fechaNacimiento: "1995-03-04", jornadaMinutos: 300, sabadosAlternados: false, sabadoReferencia: null, activa: true,
    franjas: [{ diaSemana: 0, inicioMin: 540, finMin: 780 }], valores: [{ id: "v", desde: "2026-01-01", valorArs: "98765.00" }], cambios: [],
  });
  B.agregar("fotofficeMiDiaAjustes", { workspaceId: "w1", encendido: true, encendidoDesde: D("2026-12-01T00:00:00Z"), respaldoUserId: 4, agentesEncendido: true });
  B.agregar("fotofficeRolEquipo", { workspaceId: "w1", rol: "POSTVENTA", userId: 6 });
  B.agregar("fotofficeAgenteResponsable", { workspaceId: "w1", agente: "COBRANZAS", userId: 6, plazoHoras: 48 });
  const tarea = (id: string, assigneeUserId: number, dueAt: string) =>
    B.agregar("fotofficeTask", { id, workspaceId: "w1", assigneeUserId, title: `Tarea ${id}`, dueAt: D(dueAt), doneAt: null, noAplicaAt: null, required: false, subjectType: "SUELTA", subjectId: id, journeyId: null });
  tarea("t1", 5, "2026-12-20T15:00:00Z");
  tarea("t2", 5, "2026-12-28T20:00:00Z");

  // Comisiones de venta: Sabina y Camila al 10 %, sobre un solo producto.
  for (const userId of [5, 6]) B.agregar("fotofficeComisionVendedor", { workspaceId: "w1", userId, porcentaje: "10.00", desde: D("2026-01-01T00:00:00Z"), activa: true });
  B.agregar("fotofficeComisionProducto", { workspaceId: "w1", productId: "libro" });
  const venta = (id: string, saleNumber: number, createdByUserId: number, occurredAt: string, total: string, workspaceId = "w1") =>
    B.agregar("sale", { id, workspaceId, saleNumber, createdByUserId, occurredAt: D(occurredAt), status: "COMPLETADA", voidedAt: null, items: [{ description: "Fotolibro", lineTotalArs: total }] });
  venta("s1", 1, 5, "2026-12-10T15:00:00Z", "100000.00");
  venta("s2", 2, 5, "2026-11-10T15:00:00Z", "50000.00");
  venta("s3", 3, 6, "2026-12-11T15:00:00Z", "777770.00");
  // 23:30 del 30 de noviembre en Buenos Aires: todavía no es diciembre.
  venta("s4", 4, 5, "2026-12-01T02:30:00Z", "10000.00");
  B.agregar("fotofficePedido", {
    id: "p1", workspaceId: "w1", number: "2026-0001", createdByUserId: 5, vendedorUserId: null, createdAt: D("2026-12-15T15:00:00Z"), status: "CONFIRMADO", totalArs: "200000.00", clientId: "c",
    items: [{ productId: "libro", nombre: "Fotolibro grande", cantidad: 1, precioUnitario: 200000 }], cobros: [{ amountArs: "50000.00", paidAt: D("2026-12-15T15:00:00Z") }],
  });

  for (const userId of [5, 6]) B.agregar("fotofficeCuenta", { id: `cta${userId}`, workspaceId: "w1", userId, abiertaDesde: D("2026-01-01T03:00:00Z"), activa: true, createdAt: D(`2026-01-0${userId}T00:00:00Z`) });
  const mov = (id: string, userId: number, tipo: string, fecha: string, aPagarMinor: number, d = {}) =>
    B.agregar("fotofficeCuentaMovimiento", { id, workspaceId: "w1", userId, tipo, fecha: D(fecha), aPagarMinor, deudaMinor: 0, descripcion: `${tipo} ${id}`, cashMovementId: null, anulaId: null, origenRef: null, huella: null, createdAt: D(fecha), ...d });
  mov("m1", 5, "COMISION", "2026-12-10T15:00:00Z", 1_000_000, { descripcion: "Venta de evento · Boda de Ana" });
  mov("m2", 5, "COMISION", "2026-12-12T15:00:00Z", 300_000, { descripcion: "Pedido anulado" });
  mov("m3", 5, "CORRECCION", "2026-12-13T15:00:00Z", -300_000, { anulaId: "m2" });
  mov("m4", 5, "PAGO", "2026-12-20T15:00:00Z", -400_000);
  mov("m5", 6, "COMISION", "2026-12-20T15:00:00Z", 8_888_800);
});

describe("permisos", () => {
  it("el equipo lo ve quien administra con el módulo encendido", async () => {
    expect(await nombres(persona())).toEqual(["comisiones", "ver_equipo"]);
    expect(await nombres(SABI)).toEqual(["comisiones"]);
    // Ni con un rol que le dé Equipo: la pantalla pide ser dueño o administrador.
    expect(await nombres(persona({ role: "STAFF" }, { equipo: "MANAGE" }))).toEqual(["comisiones"]);
    expect(await nombres(persona({}, { equipo: "NONE", sales: "MANAGE" }))).toEqual(["comisiones"]);
  });
});

describe("ver_equipo", () => {
  it("dice quiénes son, su horario de hoy, lo que tienen a cargo y su carga", async () => {
    const { texto, mal } = await usar("ver_equipo");
    expect(mal).toBe(false);
    const de = (n: string) => texto.split("\n- ").find((r) => r.startsWith(n))!;
    expect(texto).toContain("3 personas");
    expect(de("Daniel")).toContain("Dueño");
    expect(de("Sabina")).toMatch(/Equipo.*hoy 9.*a 13/s);
    expect(de("Sabina")).toMatch(/1 atrasada.*1 para hoy/s);
    expect(de("Camila")).toMatch(/postventa/i);
    expect(de("Camila")).toContain("Cobranzas");
  });
  it("no muestra sueldos, nacimientos ni gente de otro estudio", async () => {
    const { texto } = await usar("ver_equipo");
    expect(texto).not.toMatch(/98\.?765|1995|Intruso|@x\.com/);
    expect((await usar("ver_equipo", {}, OTRO)).texto).not.toMatch(/Sabina|Camila/);
  });
  it("con «Mi día» apagado no inventa la carga", async () => {
    B.datos.fotofficeMiDiaAjustes[0].encendido = false;
    const { texto } = await usar("ver_equipo");
    expect(texto).toContain("«Mi día» está apagado");
    expect(texto).not.toContain("atrasada");
  });
});

describe("comisiones", () => {
  it("la persona ve sólo las suyas: lo ganado en el mes, lo que espera el cobro, lo pagado y el saldo", async () => {
    const { texto, mal } = await usar("comisiones", {}, SABI);
    expect(mal).toBe(false);
    expect(texto).toMatch(/ganado \$ ?10\.000/);
    expect(texto).toMatch(/espera.*\$ ?20\.000/);
    expect(texto).toMatch(/comisiones anotadas \$ ?10\.000/);
    expect(texto).toMatch(/pagado \$ ?4\.000/);
    expect(texto).toMatch(/pendiente de pago hoy \$ ?6\.000/);
    expect(texto).not.toMatch(/Camila|77\.777|88\.888|Pedido anulado/);
  });
  it("si pide las de otra persona, no le muestra nada ni le confirma que existe", async () => {
    const camila = await usar("comisiones", { persona: "Camila" }, SABI);
    const nadie = await usar("comisiones", { persona: "Zulema" }, SABI);
    expect(camila.mal).toBe(true);
    expect(camila.texto).toBe(nadie.texto);
    expect(camila.texto).not.toMatch(/Camila|\$/);
  });
  it("el rol se relee de la base: decirse dueña no alcanza para ver las ventas de las demás", async () => {
    const { texto } = await usar("comisiones", {}, persona({ userId: 5, userLabel: "Sabina" }, { sales: "MANAGE", equipo: "NONE" }));
    expect(texto).not.toMatch(/Camila|77\.777/);
  });
  it("quien administra ve las de todas, o las de una", async () => {
    const todas = (await usar("comisiones")).texto;
    expect(todas).toMatch(/Sabina[^\n]*10\.000/);
    expect(todas).toMatch(/Camila[^\n]*77\.777/);
    expect(todas).toMatch(/Camila[^\n]*88\.888/);
    const una = (await usar("comisiones", { persona: "sabina" })).texto;
    expect(una).not.toContain("Camila");
    expect(una).toContain("Venta 1");
    expect((await usar("comisiones", { persona: "Zulema" })).mal).toBe(true);
  });
  it("el período corta en hora argentina, y un día que no existe se rechaza", async () => {
    expect((await usar("comisiones", { persona: "Sabina", desde: "2026-11-01", hasta: "2026-11-30" })).texto).toMatch(/ganado \$ ?6\.000/);
    expect((await usar("comisiones", { desde: "2026-02-31" })).mal).toBe(true);
    expect((await usar("comisiones", { desde: "2026-12-10", hasta: "2026-12-01" })).mal).toBe(true);
  });
  it("con Equipo apagado no hay cuentas; sin Ventas no hay comisiones de venta; sin nada, avisa", async () => {
    B.datos.workspaceFeatureModule[0].enabled = false;
    expect((await usar("comisiones", {}, SABI)).texto).not.toMatch(/anotadas|pendiente de pago hoy/);
    const sinNada = await usar("comisiones", {}, { ...SABI, acceso: { role: "STAFF", levels: {} } as Persona["acceso"] });
    expect(sinNada.mal).toBe(true);
    B.datos.workspaceFeatureModule[0].enabled = true;
    const soloCuenta = (await usar("comisiones", {}, { ...SABI, acceso: { role: "STAFF", levels: {} } as Persona["acceso"] })).texto;
    expect(soloCuenta).toMatch(/pendiente de pago hoy/);
    expect(soloCuenta).not.toMatch(/ganado \$/);
  });
  it("la deuda pactada dice quién le debe a quién, como en la pantalla", async () => {
    const deuda = B.datos.fotofficeCuentaMovimiento[0];
    deuda.deudaMinor = 250_000;
    expect((await usar("comisiones", {}, SABI)).texto).toMatch(/deuda pactada: el estudio le debe \$ ?2\.500/);
    deuda.deudaMinor = -250_000;
    expect((await usar("comisiones", {}, SABI)).texto).toMatch(/deuda pactada: le debe al estudio \$ ?2\.500/);
  });
  it("no escribe nada y otro estudio no ve nada", async () => {
    const antes = B.datos.fotofficeCuentaMovimiento.length;
    expect((await usar("comisiones", {}, OTRO)).texto).not.toMatch(/Sabina|Camila|\$ ?\d{2}/);
    expect(B.datos.fotofficeCuentaMovimiento).toHaveLength(antes);
  });
});
