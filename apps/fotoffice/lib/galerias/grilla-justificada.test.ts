import { describe, expect, it } from "vitest";
import { filasJustificadas, PROPORCION_DE_RESERVA } from "./grilla-justificada";

const f = (id: string, width: number | null = 300, height: number | null = 200) => ({ id, width, height });
const suma = (fila: { ancho: number }[], sep: number) => fila.reduce((a, c) => a + c.ancho, 0) + sep * (fila.length - 1);

describe("filasJustificadas", () => {
  it("tres fotos 3:2 caben en una sola fila sin estirar, con el alto objetivo", () => {
    const r = filasJustificadas([f("a"), f("b"), f("c")], 1000, 200, 6);
    expect(r).toHaveLength(1);
    expect(r[0].every((c) => c.alto === 200)).toBe(true);
  });
  it("cinco fotos 3:2: la primera fila ocupa el ancho del contenedor", () => {
    const r = filasJustificadas([f("a"), f("b"), f("c"), f("d"), f("e")], 1000, 200, 6);
    expect(Math.abs(suma(r[0], 6) - 1000)).toBeLessThanOrEqual(1);
  });
  it("una foto sin medidas se trata como 1,5", () => {
    const r = filasJustificadas([f("a", null, null)], 1000, 200, 6);
    expect(PROPORCION_DE_RESERVA).toBe(1.5);
    expect(r[0][0].ancho).toBeCloseTo(300);
  });
  it("todas las filas menos la última suman exactamente el ancho", () => {
    const fotos = Array.from({ length: 23 }, (_, i) => f(`x${i}`, 200 + ((i * 97) % 400), 300));
    const r = filasJustificadas(fotos, 977, 180, 6);
    expect(r.length).toBeGreaterThan(1);
    for (const fila of r.slice(0, -1)) expect(Math.round(suma(fila, 6))).toBe(977);
    expect(r[r.length - 1].every((c) => c.alto === 180)).toBe(true);
  });
  it("una foto más ancha que el contenedor forma su propia fila ajustada", () => {
    const r = filasJustificadas([f("a", 5000, 100)], 400, 200, 6);
    expect(r[0]).toHaveLength(1);
    expect(r[0][0].ancho).toBeCloseTo(400);
  });
  it("sin fotos o con ancho no positivo devuelve []", () => {
    expect(filasJustificadas([], 1000, 200, 6)).toEqual([]);
    expect(filasJustificadas([f("a")], 0, 200, 6)).toEqual([]);
  });
});
