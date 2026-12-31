import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
const H = vi.hoisted(() => ({ sincronizar: vi.fn(async (_w: string) => undefined) }));

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { JsonNull: null } }));
vi.mock("@/lib/cuentas/servidor", () => ({ sincronizarDespuesDeCobro: H.sincronizar }));

const { vendedorDelCliente } = await import("./vendedor");
const P = await import("@/lib/pedidos/pedidos");
const { MENSAJES_PEDIDO: M } = await import("@/lib/pedidos/acceso");

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- la base en memoria tipa el cliente como mapa suelto
const DB = B.prisma as any;
const AHORA = new Date("2026-12-21T15:00:00.000Z");
const hace = (horas: number) => new Date(AHORA.getTime() - horas * 3_600_000);

function chat(p: Record<string, unknown>) {
  B.agregar("fotofficeWaChat", { workspaceId: "w1", waId: `54934${B.datos.fotofficeWaChat.length}`, clientId: "c1", estado: "HUMANO", ultimoMensajeEn: hace(1), ...p });
}

beforeEach(() => {
  B.vaciar();
  H.sincronizar.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("vendedorDelCliente", () => {
  it("sin chats (o sin vendedor/a) devuelve null", async () => {
    expect(await vendedorDelCliente(DB, "w1", "c1")).toBeNull();
    chat({ vendedorUserId: null, tomadoEn: null, motivoPase: "EVENTO" });
    expect(await vendedorDelCliente(DB, "w1", "c1")).toBeNull();
  });

  it("con la atención en curso (HUMANO y asignado a quien la tomó) devuelve a esa persona", async () => {
    chat({ vendedorUserId: 7, asignadoUserId: 7, tomadoEn: hace(5), motivoPase: "EVENTO" });
    expect(await vendedorDelCliente(DB, "w1", "c1")).toBe(7);
  });

  it("elige el chat en curso tomado más recientemente", async () => {
    chat({ vendedorUserId: 7, asignadoUserId: 7, tomadoEn: hace(48), motivoPase: "EVENTO" });
    chat({ vendedorUserId: 8, asignadoUserId: 8, tomadoEn: hace(2), motivoPase: "EVENTO" });
    chat({ vendedorUserId: 9, asignadoUserId: 9, tomadoEn: hace(10), motivoPase: "EVENTO" });
    expect(await vendedorDelCliente(DB, "w1", "c1")).toBe(8);
  });

  it("un chat resuelto (sin asignado, aunque conserve a quien lo tomó) no da vendedor/a", async () => {
    chat({ vendedorUserId: 7, asignadoUserId: null, tomadoEn: hace(5), motivoPase: null, estado: "RESUELTO" });
    expect(await vendedorDelCliente(DB, "w1", "c1")).toBeNull();
  });

  it("un chat derivado a otra persona no da vendedor/a", async () => {
    chat({ vendedorUserId: 7, asignadoUserId: 4, tomadoEn: hace(5), motivoPase: "EVENTO" });
    expect(await vendedorDelCliente(DB, "w1", "c1")).toBeNull();
  });

  it("no mira chats de otro cliente ni de otra institución", async () => {
    chat({ vendedorUserId: 7, asignadoUserId: 7, tomadoEn: hace(5), clientId: "c2" });
    chat({ vendedorUserId: 8, asignadoUserId: 8, tomadoEn: hace(5), workspaceId: "w2" });
    expect(await vendedorDelCliente(DB, "w1", "c1")).toBeNull();
  });
  it("si la consulta abierta del cliente tiene dueña, es ella, aunque el chat lo haya tomado otra persona", async () => {
    B.agregar("serviceSalesLead", { id: "l1", workspaceId: "w1", status: "QUOTED" });
    B.agregar("fotofficeConsulta", { workspaceId: "w1", leadId: "l1", clientId: "c1", vendedoraUserId: 9 });
    chat({ vendedorUserId: 7, asignadoUserId: 7, tomadoEn: hace(5) });
    expect(await vendedorDelCliente(DB, "w1", "c1")).toBe(9);
  });

  it("con la consulta cerrada, o a nombre del dueño del espacio, vale la regla del chat tomado", async () => {
    B.agregar("workspaceMembership", { workspaceId: "w1", userId: 1, role: "WORKSPACE_OWNER" });
    B.agregar("serviceSalesLead", { id: "l1", workspaceId: "w1", status: "LOST" });
    B.agregar("fotofficeConsulta", { workspaceId: "w1", leadId: "l1", clientId: "c1", vendedoraUserId: 9 });
    chat({ vendedorUserId: 7, asignadoUserId: 7, tomadoEn: hace(5) });
    expect(await vendedorDelCliente(DB, "w1", "c1")).toBe(7);
    B.datos.serviceSalesLead[0].status = "NEW";
    B.datos.fotofficeConsulta[0].vendedoraUserId = 1;
    expect(await vendedorDelCliente(DB, "w1", "c1")).toBe(7);
  });
  function abierta(leadId: string, vendedoraUserId: number | null, createdAt: Date) {
    B.agregar("serviceSalesLead", { id: leadId, workspaceId: "w1", status: "QUOTED" });
    B.agregar("fotofficeConsulta", { workspaceId: "w1", leadId, clientId: "c1", vendedoraUserId, createdAt });
  }

  it("con dos consultas abiertas, cada presupuesto recibe la dueña de la suya", async () => {
    abierta("la", 7, hace(48));
    abierta("lb", 8, hace(2));
    expect(await vendedorDelCliente(DB, "w1", "c1", "la")).toBe(7);
    expect(await vendedorDelCliente(DB, "w1", "c1", "lb")).toBe(8);
  });

  it("si sólo la otra consulta tiene dueña, no la toma: vale la regla del chat", async () => {
    abierta("la", null, hace(48));
    abierta("lb", 8, hace(2));
    expect(await vendedorDelCliente(DB, "w1", "c1", "la")).toBeNull();
    chat({ vendedorUserId: 7, asignadoUserId: 7, tomadoEn: hace(5) });
    expect(await vendedorDelCliente(DB, "w1", "c1", "la")).toBe(7);
  });
});

describe("cambiarVendedorDelPedido", () => {
  const niveles = { orders: "MANAGE" };
  const DUENO = { workspaceId: "w1", userId: 1, userLabel: "Dueño", role: "WORKSPACE_OWNER", acceso: { role: "WORKSPACE_OWNER", levels: niveles } as never };
  const ADMIN = { workspaceId: "w1", userId: 2, userLabel: "Admin", role: "WORKSPACE_ADMIN", acceso: { role: "WORKSPACE_ADMIN", levels: niveles } as never };
  const EQUIPO = { workspaceId: "w1", userId: 3, userLabel: "Sabi", role: "STAFF", acceso: { role: "STAFF", levels: niveles } as never };
  const OTRO = { workspaceId: "w2", userId: 9, userLabel: "Otro", role: "WORKSPACE_OWNER", acceso: { role: "WORKSPACE_OWNER", levels: niveles } as never };
  const pedido = () => B.datos.fotofficePedido.find((p) => p.id === "ped-1")!;

  beforeEach(() => {
    B.agregar("fotofficePedido", { id: "ped-1", workspaceId: "w1", number: "2026-0001", status: "CONFIRMADO", clientId: "c1", vendedorUserId: null });
    for (const userId of [1, 2, 3, 4]) B.agregar("workspaceMembership", { workspaceId: "w1", userId, role: "STAFF" });
    B.agregar("workspaceMembership", { workspaceId: "w2", userId: 9, role: "WORKSPACE_OWNER" });
  });

  const modoDisponibles = () => B.agregar("fotofficeConsultaAjustes", { workspaceId: "w1", notifyEmail: true, createTask: true, consultasEventos: "DISPONIBLES" });

  it("el dueño o un administrador lo cambian por alguien del equipo o lo dejan sin vendedor/a, y se sincronizan las cuentas", async () => {
    modoDisponibles();
    expect(await P.cambiarVendedorDelPedido(DUENO, "ped-1", 4)).toEqual({ ok: true });
    expect(pedido().vendedorUserId).toBe(4);
    expect(H.sincronizar).toHaveBeenCalledWith("w1");
    expect(await P.cambiarVendedorDelPedido(ADMIN, "ped-1", null)).toEqual({ ok: true });
    expect(pedido().vendedorUserId).toBeNull();
    expect(H.sincronizar).toHaveBeenCalledTimes(2);
  });

  it("I2: en modo RESPONSABLE no se le pone vendedor/a a un pedido que no tiene", async () => {
    expect(await P.cambiarVendedorDelPedido(DUENO, "ped-1", 4)).toEqual({ ok: false, error: M.vendedorSinDisponibles });
    expect(pedido().vendedorUserId).toBeNull();
    expect(H.sincronizar).not.toHaveBeenCalled();
  });

  it("I2: en modo RESPONSABLE uno que ya tiene vendedor/a se puede cambiar o quitar", async () => {
    pedido().vendedorUserId = 3;
    expect(await P.cambiarVendedorDelPedido(DUENO, "ped-1", 4)).toEqual({ ok: true });
    expect(pedido().vendedorUserId).toBe(4);
    expect(await P.cambiarVendedorDelPedido(DUENO, "ped-1", null)).toEqual({ ok: true });
    expect(pedido().vendedorUserId).toBeNull();
  });

  it("el resto del equipo no puede, aunque gestione pedidos", async () => {
    expect(await P.cambiarVendedorDelPedido(EQUIPO, "ped-1", 3)).toEqual({ ok: false, error: M.sinPermiso });
    expect(pedido().vendedorUserId).toBeNull();
    expect(H.sincronizar).not.toHaveBeenCalled();
  });

  it("alguien que no es del equipo, un id raro o un pedido de otra institución no se aceptan", async () => {
    modoDisponibles();
    expect(await P.cambiarVendedorDelPedido(DUENO, "ped-1", 9)).toEqual({ ok: false, error: M.vendedor });
    expect(await P.cambiarVendedorDelPedido(DUENO, "ped-1", 1.5)).toEqual({ ok: false, error: M.datosInvalidos });
    expect(await P.cambiarVendedorDelPedido(OTRO, "ped-1", 9)).toEqual({ ok: false, error: M.noExiste });
    expect(pedido().vendedorUserId).toBeNull();
    expect(H.sincronizar).not.toHaveBeenCalled();
  });
});

describe("comisiones de fotolibros", () => {
  // Las tablas de comisiones que se cuelgan sobre la base en memoria se sacan al terminar.
  afterEach(() => {
    for (const t of ["fotofficeComisionVendedor", "fotofficeComisionProducto", "sale"]) delete DB[t];
  });

  it("un pedido con vendedor/a (venta de evento) no suma a la comisión de fotolibros", async () => {
    // Las tablas de comisiones no están en la base en memoria: se cuelgan acá, sólo para esta prueba.
    Object.assign(DB, {
      fotofficeComisionVendedor: { findMany: async () => [{ userId: 3, porcentaje: { toString: () => "10" }, desde: hace(24 * 30), activa: true }] },
      fotofficeComisionProducto: { findMany: async () => [{ productId: "prod-libro" }] },
      sale: { findMany: async () => [] },
    });
    const items = [{ productId: "prod-libro", nombre: "Fotolibro", cantidad: 1, precioUnitario: 100000 }];
    // `cobros: []` hace de la relación que la base en memoria no arma.
    const base = { workspaceId: "w1", status: "CONFIRMADO", clientId: "c1", createdByUserId: 3, createdAt: hace(2), items, totalArs: "100000.00", cobros: [] };
    B.agregar("fotofficePedido", { ...base, id: "ped-libro", number: "2026-0010", vendedorUserId: null });
    B.agregar("fotofficePedido", { ...base, id: "ped-evento", number: "2026-0011", vendedorUserId: 3 });
    const { comisionesDelWorkspace } = await import("@/lib/comisiones/servidor");
    const { comisiones } = await comisionesDelWorkspace("w1");
    const ids = JSON.stringify(comisiones);
    expect(ids).toContain("ped-libro");
    expect(ids).not.toContain("ped-evento");
  });
});
