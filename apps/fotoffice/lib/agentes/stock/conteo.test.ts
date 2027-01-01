import { describe, expect, it } from "vitest";
import {
  ROLLO_KODAK,
  copiasKodak,
  enlaceDelConteo,
  esDiferenciaGrande,
  esKodak305,
  esSiempre,
  lunesDe,
  renglonesDelConteo,
  unidadesContadas,
} from "./conteo";

describe("copiasKodak", () => {
  it("cada rollo sin abrir vale 320 copias, más lo que queda en el puesto", () => {
    expect(ROLLO_KODAK).toBe(320);
    expect(copiasKodak(1, 212)).toBe(532);
    expect(copiasKodak(0, 0)).toBe(0);
  });
});

describe("unidadesContadas", () => {
  it("el ribbon Kodak cuenta rollos y copias", () => {
    expect(unidadesContadas({ esKodak: true, rollos: 1, copias: 212 })).toBe(532);
    expect(unidadesContadas({ esKodak: true })).toBe(0);
  });

  it("con unidad de compra: paquetes por unidades más sueltos", () => {
    expect(unidadesContadas({ paquetes: 3, sueltos: 40, unidadesPorCompra: 100 })).toBe(340);
    expect(unidadesContadas({ paquetes: 2, unidadesPorCompra: 100 })).toBe(200);
  });

  it("sin unidad de compra: sólo los sueltos", () => {
    expect(unidadesContadas({ sueltos: 3 })).toBe(3);
    expect(unidadesContadas({ paquetes: 5, sueltos: 3, unidadesPorCompra: null })).toBe(3);
    expect(unidadesContadas({ sueltos: 3, unidadesPorCompra: 0 })).toBe(3);
    expect(unidadesContadas({})).toBe(0);
  });

  it("rechaza números negativos o con decimales", () => {
    expect(() => unidadesContadas({ sueltos: -1 })).toThrow(RangeError);
    expect(() => unidadesContadas({ paquetes: 1.5, unidadesPorCompra: 100 })).toThrow(RangeError);
    expect(() => unidadesContadas({ esKodak: true, rollos: -1 })).toThrow(RangeError);
    expect(() => unidadesContadas({ esKodak: true, copias: 2.5 })).toThrow(RangeError);
    expect(() => unidadesContadas({ sueltos: 1, unidadesPorCompra: -100 })).toThrow(RangeError);
    expect(() => unidadesContadas({ sueltos: Number.NaN })).toThrow(RangeError);
  });
});

describe("esDiferenciaGrande", () => {
  it("pide más del 15 % y al menos 10 unidades", () => {
    expect(esDiferenciaGrande(450, 212)).toBe(true);
    expect(esDiferenciaGrande(50, 41)).toBe(false); // 9 unidades
    expect(esDiferenciaGrande(100, 114)).toBe(false); // 14 %
    expect(esDiferenciaGrande(100, 115)).toBe(false); // 15 % justo
    expect(esDiferenciaGrande(100, 116)).toBe(true);
    expect(esDiferenciaGrande(50, 40)).toBe(true); // 10 unidades justas
    expect(esDiferenciaGrande(0, 12)).toBe(true);
    expect(esDiferenciaGrande(-100, -80)).toBe(true);
    expect(esDiferenciaGrande(10, 10)).toBe(false);
  });
});

describe("renglonesDelConteo", () => {
  const todos = ["kodak", "sobres", "f1", "f2", "d1", "d2", "m1", "m2", "m3", "m4"];

  it("corta en 6, con los de siempre primero y en el orden de prioridad", () => {
    expect(
      renglonesDelConteo({
        siempre: ["kodak", "sobres"],
        conFaltante: ["f1", "f2"],
        conDiferenciaAnterior: ["d1", "d2"],
        masMovidos: ["m1", "m2", "m3", "m4"],
        conMovimiento60: new Set(todos),
      }),
    ).toEqual(["kodak", "sobres", "f1", "f2", "d1", "d2"]);
  });

  it("no repite renglones", () => {
    expect(
      renglonesDelConteo({
        siempre: ["kodak", "sobres"],
        conFaltante: ["sobres", "f1", "f1"],
        conDiferenciaAnterior: ["kodak", "d1"],
        masMovidos: ["f1", "d1", "m1"],
        conMovimiento60: new Set(todos),
      }),
    ).toEqual(["kodak", "sobres", "f1", "d1", "m1"]);
  });

  it("un portarretratos sin movimiento ni faltante no entra; siempre y faltantes sí", () => {
    expect(
      renglonesDelConteo({
        siempre: ["kodak", "sobres"],
        conFaltante: ["f1"],
        conDiferenciaAnterior: ["portarretratos"],
        masMovidos: ["portarretratos", "m1"],
        conMovimiento60: new Set(["m1"]),
      }),
    ).toEqual(["kodak", "sobres", "f1", "m1"]);
  });
});

describe("lunesDe", () => {
  const lunes = (instante: string) => lunesDe(new Date(instante)).toISOString();

  it("el domingo a la noche en Argentina sigue en la semana que empezó el lunes anterior", () => {
    expect(lunes("2027-01-03T23:30:00-03:00")).toBe("2026-12-28T00:00:00.000Z");
    expect(lunes("2027-01-03T22:00:00Z")).toBe("2026-12-28T00:00:00.000Z");
  });

  it("apenas empieza el lunes en Argentina, es la semana nueva", () => {
    expect(lunes("2027-01-04T03:10:00Z")).toBe("2027-01-04T00:00:00.000Z");
  });

  it("usa la hora argentina aunque en UTC ya sea lunes", () => {
    expect(lunes("2027-01-04T02:00:00Z")).toBe("2026-12-28T00:00:00.000Z");
  });
});

describe("esSiempre y esKodak305", () => {
  it("reconoce el kit Kodak 305 y los sobres 19x24 por el nombre", () => {
    expect(esSiempre("Kit Kodak 305 6R")).toBe(true);
    expect(esSiempre("Ribbon KODAK305")).toBe(true);
    expect(esSiempre("Sobre 19 x 24")).toBe(true);
    expect(esSiempre("Sobres papel madera 19x24 cm")).toBe(true);
    expect(esSiempre("Pendrive 64 GB")).toBe(false);
    expect(esSiempre("Kodak Gold 200")).toBe(false);
    expect(esSiempre("Sobre 13x18")).toBe(false);
  });

  it("sólo el ribbon de la Kodak 305 se cuenta en rollos y copias", () => {
    expect(esKodak305("Kit Kodak 305 6R")).toBe(true);
    expect(esKodak305("Sobre 19x24")).toBe(false);
  });
});

describe("enlaceDelConteo", () => {
  it("lleva a la pantalla del conteo en «Mi día»", () => {
    expect(enlaceDelConteo("c1")).toBe("/mi-dia/conteo/c1");
  });
});
