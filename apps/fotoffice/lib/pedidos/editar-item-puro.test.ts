import { describe, expect, it } from "vitest";
import { esRenglonEditable, renglonDe, repartirBaja, totalesConRenglon } from "./editar-item-puro";

const c = (id: string, position: number, monto: number, imputado = 0, conImputaciones = imputado > 0) => ({
  id, position, montoMinor: monto, imputadoMinor: imputado, conImputaciones,
});

describe("repartirBaja", () => {
  it("achica de la última a la primera y borra la que queda en cero", () => {
    expect(repartirBaja([c("a", 1, 1000, 1000), c("b", 2, 500), c("c", 3, 300)], 600)).toEqual([{ id: "c", borrar: true }, { id: "b", montoMinor: 200 }]);
  });
  it("una cuota pagada a medias baja hasta lo cobrado", () => {
    expect(repartirBaja([c("a", 1, 1000, 400)], 600)).toEqual([{ id: "a", montoMinor: 400 }]);
  });
  it("devuelve null si lo cobrado pasa el total nuevo", () => {
    expect(repartirBaja([c("a", 1, 1000, 1000), c("b", 2, 500)], 600)).toBeNull();
  });
  it("no toca las cuotas de los cargos ni borra una con imputaciones anuladas", () => {
    expect(repartirBaja([c("a", 1, 500, 0, true), c("b", 2, 300)], 300, new Set(["b"]))).toEqual([{ id: "a", montoMinor: 200 }]);
    expect(repartirBaja([c("a", 1, 500, 0, true)], 500)).toBeNull();
  });
});

describe("totalesConRenglon", () => {
  it("suma la diferencia al subtotal, al total y a la sección, con el descuento del renglón", () => {
    const t = { subtotal: 1000, descuentoItems: 100, total: 900, renglones: { x: { bruto: 1000, descuento: 100, neto: 900 } }, secciones: [{ seccion: null, subtotal: 900, opcionales: 0 }] };
    const despues = renglonDe({ id: "x", cantidad: 2, precioUnitario: 1000, descuento: { tipo: "PORCENTAJE", valor: 10 }, seccion: null });
    expect(despues).toEqual({ bruto: 2000, descuento: 200, neto: 1800 });
    expect(totalesConRenglon(t, "x", null, t.renglones.x, despues)).toMatchObject({
      subtotal: 2000, descuentoItems: 200, total: 1800, renglones: { x: despues }, secciones: [{ seccion: null, subtotal: 1800 }],
    });
  });
  it("al quitar, saca el renglón", () => {
    const t = { total: 900, renglones: { x: { bruto: 900, descuento: 0, neto: 900 } } };
    expect(totalesConRenglon(t, "x", null, t.renglones.x, null)).toEqual({ total: 0, renglones: {} });
  });
});

describe("esRenglonEditable", () => {
  it("ni los cargos ni los opcionales se editan desde la ficha", () => {
    expect(esRenglonEditable({ id: "a", opcional: false })).toBe(true);
    expect(esRenglonEditable({ id: "cargo-1", opcional: false })).toBe(false);
    expect(esRenglonEditable({ id: "a", opcional: true })).toBe(false);
  });
});
