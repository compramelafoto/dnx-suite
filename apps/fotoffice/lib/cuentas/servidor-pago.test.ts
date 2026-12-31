import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
vi.mock("@/lib/comisiones/servidor", () => ({ comisionesDelWorkspace: vi.fn(async () => ({ comisiones: [] })) }));
const egreso = vi.hoisted(() => vi.fn(async () => ({ id: "egreso-1" })));
vi.mock("@/lib/cash/record-movement", () => ({ recordCashMovement: egreso }));
vi.mock("@/lib/cash/collection", () => ({ ensureCashCategory: vi.fn(async () => "cat-sueldos") }));

const { leerCuentas, registrarPago } = await import("./servidor");

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- la base en memoria tipa el cliente como mapa suelto
const P = B.prisma as Record<string, any>;
const W = "w1";
const EVE = 7;

const pagar = (tipo: "PAGO" | "ADELANTO") =>
  registrarPago({ workspaceId: W, userId: EVE, tipo, montoMinor: 10_000_000, accountId: "caja", paymentMethod: "TRANSFERENCIA", nota: "", autorId: 4 });

beforeEach(async () => {
  B.vaciar();
  egreso.mockClear();
  await P.user.create({ data: { id: EVE, name: "Eve", email: "eve@example.com" } });
  await P.cashAccount.create({ data: { id: "caja", workspaceId: W, isActive: true } });
  await P.fotofficeCuenta.create({ data: { workspaceId: W, userId: EVE, abiertaDesde: new Date("2026-12-01T00:00:00Z"), activa: true } });
  await P.fotofficeCuentaMovimiento.create({
    data: { workspaceId: W, userId: EVE, fecha: new Date("2026-12-08T03:00:00Z"), tipo: "SALDO_INICIAL", aPagarMinor: 2_400_000, deudaMinor: 63_062_500, descripcion: "Saldo", anulaId: null },
  });
});

describe("registrarPago con deuda pactada", () => {
  it("lo que supera el saldo a pagar baja la deuda; el egreso y el último pago son por el total", async () => {
    expect(await pagar("PAGO")).toEqual({ ok: true });
    const [cuenta] = await leerCuentas(W);
    expect(cuenta).toMatchObject({ aPagarMinor: 0, deudaMinor: 55_462_500, ultimoPago: { montoMinor: 10_000_000 } });
    expect(egreso).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ kind: "EGRESO", amountMinor: 10_000_000 }));
  });

  it("un adelanto no toca la deuda", async () => {
    expect(await pagar("ADELANTO")).toEqual({ ok: true });
    const [cuenta] = await leerCuentas(W);
    expect(cuenta).toMatchObject({ aPagarMinor: -7_600_000, deudaMinor: 63_062_500 });
  });
});
