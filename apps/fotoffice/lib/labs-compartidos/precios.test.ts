import { describe, expect, it } from "vitest";
import { TRAMOS_POR_OMISION } from "../precios-proveedor/redondeo";
import { armarActualizacion, margenTrasCosto, resumirCambios, type ProductoAfectado } from "./precios";

const base: ProductoAfectado = {
  productId: "p1",
  nombre: "Cuadro",
  precioMinor: 3_000_000,
  costoAntesMinor: 1_000_000,
  costoNuevoMinor: 1_050_000,
  precioAMano: false,
};

describe("armarActualizacion", () => {
  it("sube el costo: conserva la ganancia y tilda", () => {
    const [f] = armarActualizacion([base], TRAMOS_POR_OMISION);
    expect(f).toMatchObject({ gananciaPct: 200, precioAntesMinor: 3_000_000, precioNuevoMinor: 3_200_000, tildado: true, motivo: "SUBE" });
  });
  it("costo 1.100.000 da precio 3.300.000", () => {
    const [f] = armarActualizacion([{ ...base, costoNuevoMinor: 1_100_000 }], TRAMOS_POR_OMISION);
    expect(f!.precioNuevoMinor).toBe(3_300_000);
  });
  it("baja de costo: BAJA y destildado", () => {
    const [f] = armarActualizacion([{ ...base, costoNuevoMinor: 900_000 }], TRAMOS_POR_OMISION);
    expect(f).toMatchObject({ motivo: "BAJA", tildado: false, precioNuevoMinor: 2_700_000 });
  });
  it("precio a mano: A_MANO y destildado, suba o baje", () => {
    const sube = armarActualizacion([{ ...base, precioAMano: true }], TRAMOS_POR_OMISION)[0]!;
    const baja = armarActualizacion([{ ...base, precioAMano: true, costoNuevoMinor: 900_000 }], TRAMOS_POR_OMISION)[0]!;
    expect(sube).toMatchObject({ motivo: "A_MANO", tildado: false });
    expect(baja).toMatchObject({ motivo: "A_MANO", tildado: false });
  });
  it("costo anterior null o 0: no aparece", () => {
    expect(armarActualizacion([{ ...base, costoAntesMinor: null }, { ...base, costoAntesMinor: 0 }], TRAMOS_POR_OMISION)).toEqual([]);
  });
  it("costo igual: no aparece", () => {
    expect(armarActualizacion([{ ...base, costoNuevoMinor: 1_000_000 }], TRAMOS_POR_OMISION)).toEqual([]);
  });
  it("ordena por nombre", () => {
    const r = armarActualizacion([{ ...base, productId: "b", nombre: "Zeta" }, { ...base, productId: "a", nombre: "Álbum" }], TRAMOS_POR_OMISION);
    expect(r.map((x) => x.productId)).toEqual(["a", "b"]);
  });
});

describe("margenTrasCosto", () => {
  it("calcula el margen con el costo nuevo", () => {
    expect(margenTrasCosto(3_000_000, 1_500_000)).toBe(100);
    expect(margenTrasCosto(3_000_000, 0)).toBeNull();
  });
});

describe("resumirCambios", () => {
  it("+10 % y +20 %", () => {
    expect(resumirCambios([{ costoAntesMinor: 100, costoNuevoMinor: 110 }, { costoAntesMinor: 100, costoNuevoMinor: 120 }])).toEqual({ productos: 2, promedioPct: 15, sube: true });
  });
  it("lista vacía", () => {
    expect(resumirCambios([])).toEqual({ productos: 0, promedioPct: 0, sube: false });
  });
  it("negativo: -10 % y -20 %", () => {
    expect(resumirCambios([{ costoAntesMinor: 100, costoNuevoMinor: 90 }, { costoAntesMinor: 100, costoNuevoMinor: 80 }])).toEqual({ productos: 2, promedioPct: -15, sube: false });
  });
  it("ignora costo anterior <= 0", () => {
    expect(resumirCambios([{ costoAntesMinor: 0, costoNuevoMinor: 50 }])).toEqual({ productos: 0, promedioPct: 0, sube: false });
  });
});
