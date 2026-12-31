import { describe, expect, it } from "vitest";
import { planDeSincronizacion, huellaDe, type Anotado, type Esperado } from "./calculo";
import { comisionDelPedido, leerOrigenVentaEvento, origenVentaEvento } from "./venta-evento";

const d = (s: string) => new Date(`${s}T12:00:00.000Z`);

describe("origen de la venta de evento", () => {
  it("ida y vuelta", () => {
    const ref = origenVentaEvento("cmpedido123", 7, 8_500_000);
    expect(ref).toBe("venta-evento:cmpedido123:7:8500000");
    expect(leerOrigenVentaEvento(ref)).toEqual({ pedidoId: "cmpedido123", userId: 7, comisionMinor: 8_500_000 });
  });

  it("lo que no es de una venta de evento o está mal formado da null", () => {
    expect(leerOrigenVentaEvento("comision:PEDIDO:abc")).toBeNull();
    expect(leerOrigenVentaEvento("venta-evento:abc:7")).toBeNull();
    expect(leerOrigenVentaEvento("venta-evento::7:100")).toBeNull();
    expect(leerOrigenVentaEvento("venta-evento:abc:x:100")).toBeNull();
    expect(leerOrigenVentaEvento("venta-evento:abc:7:1.5")).toBeNull();
    expect(leerOrigenVentaEvento("venta-evento:abc:0:100")).toBeNull();
  });
});

describe("comisionDelPedido", () => {
  const total = 85_000_000; // 850.000,00 $ en centavos

  it("10 % del total, ganado con el primer cobro (la seña)", () => {
    const r = comisionDelPedido(
      { totalMinor: total, cancelado: false, cobros: [{ montoMinor: 50_000_000, fecha: d("2026-12-20") }, { montoMinor: 25_500_000, fecha: d("2026-12-10") }] },
      10,
    );
    expect(r).toEqual({ comisionMinor: 8_500_000, fecha: d("2026-12-10") });
  });

  it("cancelado → null", () => {
    expect(comisionDelPedido({ totalMinor: total, cancelado: true, cobros: [{ montoMinor: 1_000, fecha: d("2026-12-10") }] }, 10)).toBeNull();
  });

  it("sin cobros → null", () => {
    expect(comisionDelPedido({ totalMinor: total, cancelado: false, cobros: [] }, 10)).toBeNull();
  });

  it("total en cero o porcentaje en cero → null", () => {
    const cobros = [{ montoMinor: 1_000, fecha: d("2026-12-10") }];
    expect(comisionDelPedido({ totalMinor: 0, cancelado: false, cobros }, 10)).toBeNull();
    expect(comisionDelPedido({ totalMinor: total, cancelado: false, cobros }, 0)).toBeNull();
  });
});

describe("la venta de evento con planDeSincronizacion", () => {
  const esperado = (ref: string, comisionMinor: number, fecha = d("2026-12-10")): Esperado => ({
    origenRef: ref,
    fecha,
    tipo: "COMISION",
    descripcion: "Venta de evento · Pedido 2026-0100 · 10 % de $ 850.000",
    comisionMinor,
  });
  const anotado = (ref: string, comisionMinor: number): Anotado => ({
    origenRef: ref,
    aPagarMinor: comisionMinor,
    deudaMinor: 0,
    huella: huellaDe(esperado(ref, comisionMinor)),
  });

  it("cambia el total: corrige el ref viejo y anota el nuevo; el neto es la comisión nueva", () => {
    const viejo = origenVentaEvento("p1", 7, 8_500_000);
    const nuevo = origenVentaEvento("p1", 7, 9_000_000);
    const pasos = planDeSincronizacion([esperado(nuevo, 9_000_000)], new Set(), [anotado(viejo, 8_500_000)], 0);
    expect(pasos.map((p) => [p.accion, p.accion === "CORREGIR" ? p.origenRef : p.esperado.origenRef])).toEqual([
      ["CORREGIR", viejo],
      ["ANOTAR", nuevo],
    ]);
    const neto = 8_500_000 + pasos.reduce((s, p) => s + p.efecto.aPagarMinor, 0);
    expect(neto).toBe(9_000_000);
    expect(pasos.every((p) => p.efecto.deudaMinor === 0)).toBe(true);
  });

  it("se cancela después de la seña: se corrige a cero y no se anota nada", () => {
    const ref = origenVentaEvento("p1", 7, 8_500_000);
    const pasos = planDeSincronizacion([], new Set(), [anotado(ref, 8_500_000)], 0);
    expect(pasos).toHaveLength(1);
    expect(pasos[0]).toMatchObject({ accion: "CORREGIR", origenRef: ref, efecto: { aPagarMinor: -8_500_000 } });
    expect(8_500_000 + pasos[0]!.efecto.aPagarMinor).toBe(0);
  });

  it("cambia el vendedor/a: a la persona de antes se le corrige (a la nueva la anota su propia cuenta)", () => {
    const ref = origenVentaEvento("p1", 7, 8_500_000);
    // En la cuenta de la 7 ya no hay candidato (el pedido es de la 9) y su ref dejó de ser válido.
    const pasos = planDeSincronizacion([], new Set(), [anotado(ref, 8_500_000)], 0);
    expect(pasos).toHaveLength(1);
    expect(pasos[0]).toMatchObject({ accion: "CORREGIR", origenRef: ref, efecto: { aPagarMinor: -8_500_000 } });
    // En la cuenta de la 9: anota el ref nuevo con su userId.
    const nuevo = origenVentaEvento("p1", 9, 8_500_000);
    const deLaNueva = planDeSincronizacion([esperado(nuevo, 8_500_000)], new Set(), [], 0);
    expect(deLaNueva).toMatchObject([{ accion: "ANOTAR", esperado: { origenRef: nuevo }, efecto: { aPagarMinor: 8_500_000, deudaMinor: 0 } }]);
  });

  it("sigue igual: es idempotente", () => {
    const ref = origenVentaEvento("p1", 7, 8_500_000);
    expect(planDeSincronizacion([esperado(ref, 8_500_000)], new Set([ref]), [anotado(ref, 8_500_000)], 0)).toEqual([]);
  });
});
