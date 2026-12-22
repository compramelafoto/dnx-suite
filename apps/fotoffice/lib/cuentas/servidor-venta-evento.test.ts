import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
// Las comisiones de pedidos y ventas no son de esta prueba (y leen tablas que la base en memoria no tiene).
vi.mock("@/lib/comisiones/servidor", () => ({ comisionesDelWorkspace: vi.fn(async () => ({ comisiones: [] })) }));

const { sincronizarCuenta } = await import("./servidor");

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- la base en memoria tipa el cliente como mapa suelto
const P = B.prisma as Record<string, any>;
const W = "w1";
const ABIERTA = new Date("2026-12-01T00:00:00.000Z");
const SENA = new Date("2026-12-15T15:00:00.000Z");

type Mov = { userId: number; tipo: string; aPagarMinor: number; deudaMinor: number; origenRef: string | null; huella: string | null; fecha: Date; descripcion: string };
const movs = (userId: number) => (B.datos.fotofficeCuentaMovimiento as unknown as Mov[]).filter((m) => m.userId === userId);
const aPagar = (userId: number) => movs(userId).reduce((s, m) => s + m.aPagarMinor, 0);

async function ajustes(consultasEventos: "RESPONSABLE" | "DISPONIBLES", comisionVentaEventoPct = 10) {
  await P.fotofficeConsultaAjustes.upsert({
    where: { workspaceId: W },
    create: { workspaceId: W, defaultOwnerUserId: null, notifyEmail: true, createTask: true, eventsPerDay: 1, consultasEventos, comisionVentaEventoPct },
    update: { consultasEventos, comisionVentaEventoPct },
  });
}

async function pedido(p: { vendedorUserId: number | null; totalArs?: string; status?: string }) {
  return (await P.fotofficePedido.create({
    data: { workspaceId: W, number: "2026-0100", status: p.status ?? "CONFIRMADO", totalArs: p.totalArs ?? "850000.00", vendedorUserId: p.vendedorUserId },
  })) as { id: string };
}

async function cobro(pedidoId: string, amountArs: string, paidAt = SENA) {
  return (await P.fotofficeCobro.create({ data: { workspaceId: W, pedidoId, paidAt, amountArs, voidedAt: null } })) as { id: string };
}

beforeEach(async () => {
  B.vaciar();
  await P.fotofficeCuenta.create({ data: { workspaceId: W, userId: 7, abiertaDesde: ABIERTA, activa: true } });
  await P.fotofficeCuenta.create({ data: { workspaceId: W, userId: 9, abiertaDesde: ABIERTA, activa: true } });
});

describe("sincronizarCuenta con ventas de eventos", () => {
  it("modo DISPONIBLES: la seña anota una COMISION del 10 % del total, con la fecha de la seña", async () => {
    await ajustes("DISPONIBLES");
    const p = await pedido({ vendedorUserId: 7 });
    await cobro(p.id, "200000.00");

    expect(await sincronizarCuenta(W, 7)).toBe(1);
    expect(movs(7)).toHaveLength(1);
    expect(movs(7)[0]).toMatchObject({
      tipo: "COMISION",
      aPagarMinor: 8_500_000,
      deudaMinor: 0,
      origenRef: `venta-evento:${p.id}:7:8500000`,
      huella: "C8500000",
      fecha: SENA,
    });
    expect(movs(7)[0]!.descripcion).toMatch(/^Venta de evento · Pedido 2026-0100 · 10 % de \$\s?850\.000$/);
    // Idempotente: otra pasada no anota nada.
    expect(await sincronizarCuenta(W, 7)).toBe(0);
    expect(movs(9)).toHaveLength(0);
  });

  it("modo RESPONSABLE: no anota nada", async () => {
    await ajustes("RESPONSABLE");
    const p = await pedido({ vendedorUserId: 7 });
    await cobro(p.id, "200000.00");
    expect(await sincronizarCuenta(W, 7)).toBe(0);
  });

  it("sin cobros, o con la seña antes de que se abriera la cuenta: no anota", async () => {
    await ajustes("DISPONIBLES");
    const p = await pedido({ vendedorUserId: 7 });
    expect(await sincronizarCuenta(W, 7)).toBe(0);
    await cobro(p.id, "200000.00", new Date("2026-11-20T12:00:00.000Z"));
    expect(await sincronizarCuenta(W, 7)).toBe(0);
  });

  it("se anula la seña: se corrige y el neto queda en cero", async () => {
    await ajustes("DISPONIBLES");
    const p = await pedido({ vendedorUserId: 7 });
    const c = await cobro(p.id, "200000.00");
    await sincronizarCuenta(W, 7);
    await P.fotofficeCobro.update({ where: { id: c.id }, data: { voidedAt: new Date() } });
    expect(await sincronizarCuenta(W, 7)).toBe(1);
    expect(movs(7).map((m) => m.tipo)).toEqual(["COMISION", "CORRECCION"]);
    expect(movs(7)[1]!.descripcion).toMatch(/^Corrección \(el pedido se canceló, se anularon sus cobros o cambió el vendedor\/a.*\): Venta de evento · Pedido 2026-0100/);
    expect(aPagar(7)).toBe(0);
  });

  it("se cancela el pedido después de la seña: se corrige", async () => {
    await ajustes("DISPONIBLES");
    const p = await pedido({ vendedorUserId: 7 });
    await cobro(p.id, "200000.00");
    await sincronizarCuenta(W, 7);
    await P.fotofficePedido.update({ where: { id: p.id }, data: { status: "CANCELADO" } });
    await sincronizarCuenta(W, 7);
    expect(aPagar(7)).toBe(0);
  });

  it("cambia el vendedor/a: a la de antes se le corrige y la nueva la gana", async () => {
    await ajustes("DISPONIBLES");
    const p = await pedido({ vendedorUserId: 7 });
    await cobro(p.id, "200000.00");
    await sincronizarCuenta(W, 7);
    await P.fotofficePedido.update({ where: { id: p.id }, data: { vendedorUserId: 9 } });
    await sincronizarCuenta(W, 7);
    await sincronizarCuenta(W, 9);
    expect(aPagar(7)).toBe(0);
    expect(aPagar(9)).toBe(8_500_000);
    expect(movs(9)[0]!.origenRef).toBe(`venta-evento:${p.id}:9:8500000`);
  });

  it("cambia el total: corrige lo anotado y anota la comisión nueva", async () => {
    await ajustes("DISPONIBLES");
    const p = await pedido({ vendedorUserId: 7 });
    await cobro(p.id, "200000.00");
    await sincronizarCuenta(W, 7);
    await P.fotofficePedido.update({ where: { id: p.id }, data: { totalArs: "900000.00" } });
    expect(await sincronizarCuenta(W, 7)).toBe(2);
    expect(movs(7).map((m) => m.tipo)).toEqual(["COMISION", "CORRECCION", "COMISION"]);
    expect(aPagar(7)).toBe(9_000_000);
  });

  it("cambia el porcentaje: recalcula lo que sigue válido (excepción deliberada)", async () => {
    await ajustes("DISPONIBLES");
    const p = await pedido({ vendedorUserId: 7 });
    await cobro(p.id, "200000.00");
    await sincronizarCuenta(W, 7);
    await ajustes("DISPONIBLES", 15);
    await sincronizarCuenta(W, 7);
    expect(aPagar(7)).toBe(12_750_000);
  });

  it("apagar el modo no revierte lo ya ganado", async () => {
    await ajustes("DISPONIBLES");
    const p = await pedido({ vendedorUserId: 7 });
    await cobro(p.id, "200000.00");
    await sincronizarCuenta(W, 7);
    await ajustes("RESPONSABLE");
    expect(await sincronizarCuenta(W, 7)).toBe(0);
    expect(aPagar(7)).toBe(8_500_000);
  });
  it("modo apagado + cambio de %: corrige lo anotado y anota el importe nuevo (no queda en cero)", async () => {
    await ajustes("DISPONIBLES");
    const p = await pedido({ vendedorUserId: 7 });
    await cobro(p.id, "200000.00");
    await sincronizarCuenta(W, 7);
    await ajustes("RESPONSABLE", 12);
    expect(await sincronizarCuenta(W, 7)).toBe(2);
    expect(movs(7).map((m) => m.tipo)).toEqual(["COMISION", "CORRECCION", "COMISION"]);
    expect(movs(7)[2]!.origenRef).toBe(`venta-evento:${p.id}:7:10200000`);
    expect(aPagar(7)).toBe(10_200_000);
    // Y queda estable.
    expect(await sincronizarCuenta(W, 7)).toBe(0);
  });

  it("modo apagado + pedido nuevo con vendedor/a: no anota nada", async () => {
    await ajustes("RESPONSABLE");
    const p = await pedido({ vendedorUserId: 7 });
    await cobro(p.id, "200000.00");
    expect(await sincronizarCuenta(W, 7)).toBe(0);
    expect(movs(7)).toHaveLength(0);
  });
});

describe("comisión de fotolibros de un pedido que después tiene vendedor/a", () => {
  async function comisionFotolibroAnotada(pedidoId: string) {
    await P.fotofficeCuentaMovimiento.create({
      data: {
        workspaceId: W, userId: 7, fecha: SENA, tipo: "COMISION", aPagarMinor: 500_000, deudaMinor: 0,
        descripcion: "Pedido 2026-0100 · fotolibro", origenRef: `comision:PEDIDO:${pedidoId}`, huella: "C500000",
      },
    });
  }

  it("sin vendedor/a la comisión de fotolibros sigue valiendo", async () => {
    await ajustes("RESPONSABLE");
    const p = await pedido({ vendedorUserId: null });
    await cobro(p.id, "850000.00");
    await comisionFotolibroAnotada(p.id);
    expect(await sincronizarCuenta(W, 7)).toBe(0);
    expect(aPagar(7)).toBe(500_000);
  });

  it("con vendedor/a se corrige (no se paga dos veces el mismo pedido)", async () => {
    await ajustes("RESPONSABLE");
    const p = await pedido({ vendedorUserId: 9 });
    await cobro(p.id, "850000.00");
    await comisionFotolibroAnotada(p.id);
    expect(await sincronizarCuenta(W, 7)).toBe(1);
    expect(movs(7).map((m) => m.tipo)).toEqual(["COMISION", "CORRECCION"]);
    expect(aPagar(7)).toBe(0);
  });
});
