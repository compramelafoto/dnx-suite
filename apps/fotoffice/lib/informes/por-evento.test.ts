import { describe, expect, it } from "vitest";
import { dineroDelEvento, porcentajeDeGanancia, tienePendiente, totalesPorEvento, vistaPorEvento, type CuotaEvento } from "./por-evento";

const HOY = "2026-12-04";
const cuota = (position: number, dueDate: string, amountArs: number, saldo: number, estado: CuotaEvento["estado"]): CuotaEvento => ({
  id: `c${position}`,
  position,
  dueDate,
  amountArs,
  saldo,
  estado,
});

describe("dineroDelEvento", () => {
  it("suma lo que entra y lo que sale y calcula la ganancia", () => {
    const d = dineroDelEvento(
      {
        vendido: 900000,
        cobrado: 300000,
        cancelado: false,
        cuotas: [cuota(1, "2026-11-01", 300000, 0, "PAGADA"), cuota(2, "2026-11-28", 180000, 180000, "VENCIDA"), cuota(3, "2026-12-10", 420000, 420000, "PENDIENTE")],
        cuentas: [
          { id: "a", concepto: "Álbum", proveedor: "Laboratorio", importe: 95000, vence: "2026-12-20", pagada: false },
          { id: "b", concepto: "Segundo fotógrafo", proveedor: null, importe: 120000, vence: "2026-11-30", pagada: true },
          { id: "c", concepto: "Video", proveedor: null, importe: 50000, vence: "2026-12-01", pagada: false },
        ],
      },
      HOY,
    );
    expect(d.faltaCobrar).toBe(600000);
    expect(d.vencidoCobrar).toBe(180000);
    expect(d.costos).toBe(265000);
    expect(d.pagado).toBe(120000);
    expect(d.faltaPagar).toBe(145000);
    expect(d.vencidoPagar).toBe(50000);
    expect(d.gananciaPrevista).toBe(635000);
    expect(d.gananciaHastaHoy).toBe(180000);
    expect(d.entra.map((l) => [l.texto, l.detalle, l.tono])).toEqual([
      ["Seña (1 de 3)", "cobrada", "ok"],
      ["Cuota 2 de 3", "venció el 28/11", "atrasado"],
      ["Cuota 3 de 3", "vence el 10/12", "pendiente"],
    ]);
    expect(d.sale.map((l) => l.texto)).toEqual(["Segundo fotógrafo", "Video", "Álbum (Laboratorio)"]);
    expect(d.sale[1]).toMatchObject({ detalle: "venció el 01/12", tono: "atrasado" });
  });

  it("un pago único se llama así y una cuota parcial dice cuánto falta", () => {
    const d = dineroDelEvento(
      { vendido: 100000, cobrado: 40000, cancelado: false, cuotas: [cuota(1, HOY, 100000, 60000, "PARCIAL")], cuentas: [] },
      HOY,
    );
    expect(d.entra[0]).toMatchObject({ texto: "Pago único", tono: "pendiente" });
    expect(d.entra[0]!.detalle).toMatch(/^vence hoy · faltan \$\s?60\.000$/);
    expect(d.vencidoCobrar).toBe(0);
  });

  it("un pedido cancelado no suma venta ni deuda", () => {
    const d = dineroDelEvento(
      { vendido: 500000, cobrado: 0, cancelado: true, cuotas: [cuota(1, "2026-11-01", 500000, 500000, "CANCELADA")], cuentas: [] },
      HOY,
    );
    expect(d.vendido).toBe(0);
    expect(d.faltaCobrar).toBe(0);
    expect(d.vencidoCobrar).toBe(0);
    expect(d.entra[0]!.detalle).toBe("cancelada");
  });

  it("una cuenta sin fecha queda pendiente y no vencida", () => {
    const d = dineroDelEvento(
      { vendido: 0, cobrado: 0, cancelado: false, cuotas: [], cuentas: [{ id: "x", concepto: "Impresión", proveedor: null, importe: 1000.5, vence: null, pagada: false }] },
      HOY,
    );
    expect(d.sale[0]!.detalle).toBe("sin fecha");
    expect(d.vencidoPagar).toBe(0);
    expect(d.faltaPagar).toBe(1000.5);
    expect(d.gananciaPrevista).toBe(-1000.5);
  });
});

describe("totales y ayudas", () => {
  it("suma los eventos y cuenta los que tienen algo vencido", () => {
    const a = dineroDelEvento({ vendido: 1000, cobrado: 0, cancelado: false, cuotas: [cuota(1, "2026-11-01", 1000, 1000, "VENCIDA")], cuentas: [] }, HOY);
    const b = dineroDelEvento({ vendido: 2000, cobrado: 2000, cancelado: false, cuotas: [cuota(1, "2026-11-01", 2000, 0, "PAGADA")], cuentas: [] }, HOY);
    const t = totalesPorEvento([a, b]);
    expect(t).toMatchObject({ eventos: 2, vendido: 3000, cobrado: 2000, faltaCobrar: 1000, vencidoCobrar: 1000, conVencido: 1, gananciaPrevista: 3000 });
    expect(tienePendiente(a)).toBe(true);
    expect(tienePendiente(b)).toBe(false);
  });

  it("porcentaje de ganancia y vista", () => {
    expect(porcentajeDeGanancia(660, 1000)).toBe(66);
    expect(porcentajeDeGanancia(10, 0)).toBeNull();
    expect(vistaPorEvento("pendientes")).toBe("pendientes");
    expect(vistaPorEvento("otra")).toBe("mes");
  });

  it("con el total en cero (Alboom) lo vendido es la suma de las cuotas", () => {
    const d = dineroDelEvento(
      { vendido: 0, cobrado: 1000, cancelado: false, cuotas: [cuota(1, "2026-01-01", 1000, 0, "PAGADA"), cuota(2, "2026-11-01", 500, 500, "VENCIDA")], cuentas: [] },
      HOY,
    );
    expect(d.vendido).toBe(1500);
    expect(d.faltaCobrar).toBe(500);
    expect(d.vencidoCobrar).toBe(500);
  });

  it("las fechas de otro año llevan el año", () => {
    const d = dineroDelEvento(
      { vendido: 0, cobrado: 0, cancelado: false, cuotas: [cuota(1, "2025-12-04", 100, 100, "VENCIDA")], cuentas: [] },
      HOY,
    );
    expect(d.entra[0]!.detalle).toBe("venció el 04/12/2025");
  });
});
