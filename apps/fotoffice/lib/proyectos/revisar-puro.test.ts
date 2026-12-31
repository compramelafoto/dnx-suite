import { describe, expect, it } from "vitest";
import { decisionValida, fechaDeCierre, vaARevisar, vencimientoDesde } from "./revisar-puro";

const ahora = new Date("2026-12-03T12:00:00.000Z");

describe("vaARevisar", () => {
  it("manda a revisar un evento de hace más de 60 días", () => {
    expect(vaARevisar("2026-09-01", null, ahora)).toBe(true);
    expect(vaARevisar("2026-11-20", null, ahora)).toBe(false);
  });
  it("sin evento, mira el último movimiento", () => {
    expect(vaARevisar(null, new Date("2026-08-01T00:00:00Z"), ahora)).toBe(true);
    expect(vaARevisar(null, new Date("2026-11-30T00:00:00Z"), ahora)).toBe(false);
    expect(vaARevisar(null, null, ahora)).toBe(false);
  });
});

describe("fechaDeCierre", () => {
  it("sin fecha es ahora", () => expect(fechaDeCierre(undefined, ahora)).toBe(ahora));
  it("acepta un día pasado", () => expect(fechaDeCierre("2026-05-15", ahora)?.toISOString()).toBe("2026-05-15T15:00:00.000Z"));
  it("rechaza basura y fechas futuras", () => {
    expect(fechaDeCierre("15/05/2026", ahora)).toBeNull();
    expect(fechaDeCierre("2026-02-30", ahora)).toBeNull();
    expect(fechaDeCierre("2027-01-10", ahora)).toBeNull();
  });
});

describe("otras reglas", () => {
  it("valida la decisión", () => {
    expect(decisionValida("PENDIENTE")).toBe(true);
    expect(decisionValida("BORRAR")).toBe(false);
  });
  it("cuenta el vencimiento desde hoy", () => {
    expect(vencimientoDesde(ahora, 0)).toBeNull();
    expect(vencimientoDesde(ahora, 15)?.toISOString()).toBe("2026-12-18T12:00:00.000Z");
  });
});
