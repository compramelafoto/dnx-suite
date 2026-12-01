import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { prepararCobroGrupo } from "../split-1n-carrito-evento/cobro-grupo";
import { partesDelPedido, repartoDelPedido } from "./cobro";
import { poolSinLiquidar, retirosCubiertos, saldoPendiente } from "./deuda-organizador-cuentas";
import { aplicarDeudaOrganizador, calcularRepartoPiloto, RESERVA_COSTO_MP_SOBRE_TOTAL } from "./reparto";

// Venta de $3.450: foto a $3.000 + recargo de $450; el organizador cobra el 20 % de la foto.
const VENTA = { totalPesos: 3450, feePesos: 450, basePesos: 3000, porcentajeOrganizador: 20 };
const CON_ORGANIZADOR = { fotografo: "rcv-foto", referidor: null, organizador: "rcv-club" };
const RESERVA = Math.ceil(3450 * RESERVA_COSTO_MP_SOBRE_TOTAL); // 276

describe("deuda con el organizador pagada con el recargo", () => {
  it("le pasa el recargo menos la reserva para la comisión de Mercado Pago", () => {
    const r = repartoDelPedido({ ...VENTA, receivers: CON_ORGANIZADOR, saldoDeudaOrganizador: 100_000 });
    assert.equal(r.organizador, 600, "la comisión de la venta no cambia");
    assert.equal(r.fotografo, 2400, "el fotógrafo no pierde nada");
    assert.equal(r.deudaOrganizador, 450 - RESERVA);
    assert.equal(r.plataforma, RESERVA);
    assert.equal(r.fotografo + r.organizador + (r.deudaOrganizador ?? 0) + r.plataforma + r.referidor, 3450);
  });

  it("no paga más que el saldo", () => {
    const r = repartoDelPedido({ ...VENTA, receivers: CON_ORGANIZADOR, saldoDeudaOrganizador: 50 });
    assert.equal(r.deudaOrganizador, 50);
    assert.equal(r.plataforma, 400);
  });

  it("sin saldo, o sin organizador en la orden, el reparto queda como siempre", () => {
    const base = calcularRepartoPiloto({ ...VENTA, hayReferidor: false });
    assert.deepEqual(repartoDelPedido({ ...VENTA, receivers: CON_ORGANIZADOR, saldoDeudaOrganizador: 0 }), base);
    const sinOrg = repartoDelPedido({
      ...VENTA,
      receivers: { fotografo: "rcv-foto", referidor: null, organizador: null },
      saldoDeudaOrganizador: 100_000,
    });
    assert.equal(sinOrg.deudaOrganizador, undefined);
    assert.equal(sinOrg.plataforma, 450);
  });

  it("si al recargo no le alcanza para la reserva, no le pasa nada", () => {
    const r = aplicarDeudaOrganizador(
      { fotografo: 2400, referidor: 225, organizador: 600, referidorOrganizador: 0, plataforma: 225 },
      100_000,
      3450,
    );
    assert.equal(r.deudaOrganizador, undefined);
    assert.equal(r.plataforma, 225);
  });

  it("la deuda va sumada en la parte del organizador de la orden", () => {
    const r = repartoDelPedido({ ...VENTA, receivers: CON_ORGANIZADOR, saldoDeudaOrganizador: 100_000 });
    const org = partesDelPedido(r, CON_ORGANIZADOR).find((p) => p.rol === "organizador");
    assert.equal(org?.pesos, 600 + (450 - RESERVA));
  });

  it("en un carrito de evento el saldo se gasta una sola vez entre los pedidos", () => {
    const pedido = (pedidoId: number) => ({
      pedidoId,
      estadoPedido: "PENDING",
      ...VENTA,
      receivers: CON_ORGANIZADOR,
    });
    const cobro = prepararCobroGrupo({
      pedidos: [pedido(1), pedido(2)],
      estadoGrupo: null,
      payerEmail: "comprador@example.com",
      correosReceptores: [],
      maxReceptores: 10,
      saldoDeudaOrganizador: 200,
    });
    assert.ok(cobro.ok);
    const deudas = [...cobro.repartos.values()].map((r) => r.deudaOrganizador ?? 0);
    assert.deepEqual(deudas, [174, 26]);
  });
});

describe("cuentas de la deuda", () => {
  it("el saldo descuenta lo aplicado que todavía no liquidó un retiro", () => {
    assert.equal(poolSinLiquidar(1_000, 600), 400);
    assert.equal(saldoPendiente(660_620, 1_000, 600), 660_220);
    assert.equal(saldoPendiente(100, 1_000, 0), 0);
  });

  it("liquida retiros enteros y en orden, y corta en el primero que no alcanza", () => {
    const retiros = [
      { id: 5, monto: 105_880 },
      { id: 6, monto: 197_570 },
      { id: 7, monto: 79_040 },
    ];
    assert.deepEqual(retirosCubiertos(retiros, 105_879), []);
    assert.deepEqual(retirosCubiertos(retiros, 105_880), [5]);
    assert.deepEqual(retirosCubiertos(retiros, 300_000), [5]);
    assert.deepEqual(retirosCubiertos(retiros, 400_000), [5, 6, 7]);
  });
});
