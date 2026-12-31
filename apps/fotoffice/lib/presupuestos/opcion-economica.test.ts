import { describe, expect, it } from "vitest";
import { ITEM_FIESTA_ELECCION, NOMBRE_FIESTA_ELECCION, NOMBRE_PAQUETE_BASE } from "./fiesta-eleccion";
import { armarOpcionEconomica, mensajeOpcionEconomica } from "./opcion-economica";

const paquetes = [{ nombre: NOMBRE_FIESTA_ELECCION, total: 350_000 }, { nombre: NOMBRE_PAQUETE_BASE, total: 750_000 }];
const parte = (total: number, item = "Cobertura") => ({ items: [{ nombre: item }], totales: { total }, cobro: null });
const vista = (alternativas: ReturnType<typeof parte>[], estado = "ACTIVO", total = 0) => ({ ...parte(total), estado, alternativas }) as never;
const base = { paquetes, hoy: "2026-12-27", fechaEvento: "2027-03-27" };

describe("Quiero una opción más económica", () => {
  it("compara con lo más barato de la cotización y estima todas las fotos", () => {
    expect(armarOpcionEconomica({ ...base, vista: vista([parte(1_114_492), parte(750_000)]) })).toEqual({
      precio: 350_000, desde: 750_000, pagarHasta: "15/01/2027", todasLasFotos: 421_000, yaEstaEnLaCotizacion: false,
    });
  });

  it("cotización sin opciones, vencida o sin fecha del evento: también se ofrece", () => {
    expect(armarOpcionEconomica({ ...base, vista: vista([], "ACTIVO", 900_000) })).toMatchObject({ desde: 900_000 });
    expect(armarOpcionEconomica({ ...base, vista: vista([parte(750_000)], "VENCIDO") })).not.toBeNull();
    expect(armarOpcionEconomica({ ...base, fechaEvento: null, vista: vista([parte(750_000)]) })).toMatchObject({ todasLasFotos: null });
  });

  it("si la cotización ya la trae, se elige ahí; vencida, no", () => {
    const con = [parte(350_000, ITEM_FIESTA_ELECCION), parte(750_000)];
    expect(armarOpcionEconomica({ ...base, vista: vista(con) })).toMatchObject({ desde: 750_000, yaEstaEnLaCotizacion: true });
    expect(armarOpcionEconomica({ ...base, vista: vista(con, "VENCIDO") })).toMatchObject({ yaEstaEnLaCotizacion: false });
  });

  it("no se ofrece si no es más barata, no existe, el evento pasó o ya se decidió", () => {
    expect(armarOpcionEconomica({ ...base, vista: vista([parte(300_000), parte(750_000)]) })).toBeNull();
    expect(armarOpcionEconomica({ ...base, vista: vista([parte(350_000, ITEM_FIESTA_ELECCION)]) })).toBeNull();
    expect(armarOpcionEconomica({ ...base, paquetes: [], vista: vista([parte(750_000)]) })).toBeNull();
    expect(armarOpcionEconomica({ ...base, fechaEvento: "2026-12-20", vista: vista([parte(750_000)]) })).toBeNull();
    expect(armarOpcionEconomica({ ...base, vista: vista([parte(750_000)], "ACEPTADO") })).toBeNull();
    expect(armarOpcionEconomica({ ...base, vista: vista([parte(750_000)], "RECHAZADO") })).toBeNull();
  });

  it("pasado el plazo no promete una fecha de pago vieja", () => {
    expect(armarOpcionEconomica({ ...base, hoy: "2027-01-16", vista: vista([parte(750_000)]) })).toMatchObject({ pagarHasta: null });
  });

  it("el mensaje nombra el paquete y la cotización", () => {
    expect(mensajeOpcionEconomica("Carla", "2026-0082")).toBe("Hola, soy Carla. Vi la cotización N° 2026-0082 y me interesa el paquete «Fiesta + Fotos a Elección», el del QR.");
    expect(mensajeOpcionEconomica(null, null)).toMatch(/^Hola\. Vi la cotización y me interesa/);
  });
});
