import { describe, expect, it } from "vitest";
import { opcionesDeInstantanea, opcionesParaPresupuesto } from "@/lib/pedidos/opciones-pago";
import { esFiestaEleccion, ITEM_FIESTA_ELECCION, PAGO_FIESTA_ELECCION, precioTodasLasFotos, vencimientoFiestaEleccion } from "./fiesta-eleccion";

describe("Fiesta + Fotos a Elección", () => {
  it("un solo pago por el total: sin descuento ni cuotas", () => {
    const o = opcionesDeInstantanea(opcionesParaPresupuesto({ paymentOptions: PAGO_FIESTA_ELECCION }, 350_000, "2027-10-22", "2026-12-26"));
    expect(o).toHaveLength(1);
    expect(o[0]).toMatchObject({ tipo: "CONTADO", total: 350_000, cuotas: 1, descuentoPorcentaje: 0, etiqueta: "Contado" });
  });

  it("vence el 15/01/2027; después, la validez de siempre", () => {
    expect(vencimientoFiestaEleccion("2026-12-26")).toEqual(new Date("2027-01-15T00:00:00.000Z"));
    expect(vencimientoFiestaEleccion("2027-01-15")).toEqual(new Date("2027-01-15T00:00:00.000Z"));
    expect(vencimientoFiestaEleccion("2027-01-16")).toBeNull();
  });

  it("todas las fotos: la diferencia con el Extra Base más la inflación hasta el evento", () => {
    const xv = { base: 750_000, paquete: 350_000, hoy: "2026-12-26" };
    expect(precioTodasLasFotos({ ...xv, fechaEvento: "2027-01-10" })).toBe(400_000);
    expect(precioTodasLasFotos({ ...xv, fechaEvento: "2027-03-26" })).toBe(421_000);
    expect(precioTodasLasFotos({ ...xv, fechaEvento: "2027-12-26" })).toBe(493_000);
    expect(precioTodasLasFotos({ ...xv, fechaEvento: "2026-12-01" })).toBeNull();
    expect(precioTodasLasFotos({ ...xv, base: 300_000, fechaEvento: "2027-03-26" })).toBeNull();
  });

  it("se reconoce por su ítem", () => {
    expect(esFiestaEleccion([{ nombre: ITEM_FIESTA_ELECCION }])).toBe(true);
    expect(esFiestaEleccion([{ nombre: "Cobertura del día de la fiesta" }])).toBe(false);
  });
});
