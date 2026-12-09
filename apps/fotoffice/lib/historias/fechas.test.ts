import { describe, expect, it } from "vitest";
import { calcularFechas, esFiesta, muestraRepartida, tomaDesdeExif, type Toma } from "./fechas";

const t = (fecha: string, hora: number): Toma => ({ fecha, hora });

describe("tomaDesdeExif", () => {
  it("lee el texto EXIF tal cual, sin convertir zona", () => {
    expect(tomaDesdeExif("2025:03:08 23:41:02")).toEqual({ fecha: "2025-03-08", hora: 23 });
  });
  it("acepta la forma ISO que devuelve el lector de JPG", () => {
    expect(tomaDesdeExif("2025-03-09T00:05:00")).toEqual({ fecha: "2025-03-09", hora: 0 });
  });
  it("devuelve null con vacío, basura o fechas imposibles", () => {
    expect(tomaDesdeExif(undefined)).toBeNull();
    expect(tomaDesdeExif("")).toBeNull();
    expect(tomaDesdeExif("ayer a la noche")).toBeNull();
    expect(tomaDesdeExif("0000:00:00 00:00:00")).toBeNull();
    expect(tomaDesdeExif("2025:13:08 10:00:00")).toBeNull();
    expect(tomaDesdeExif("2025:02:30 10:00:00")).toBeNull();
    expect(tomaDesdeExif("2025:03:08 25:00:00")).toBeNull();
  });
});

describe("calcularFechas", () => {
  it("XV que pasa medianoche: el festejo es el día siguiente", () => {
    const tomas = [t("2025-03-08", 21), t("2025-03-08", 22), t("2025-03-08", 23), t("2025-03-09", 0), t("2025-03-09", 2)];
    expect(calcularFechas(tomas, "XV", 2025)).toEqual({
      fechaEvento: "2025-03-08", pasoMedianoche: true, fechaFestejo: "2025-03-09", revisar: false,
    });
  });
  it("XV de día: el festejo es el mismo día", () => {
    const tomas = [t("2025-03-08", 14), t("2025-03-08", 17), t("2025-03-08", 19)];
    expect(calcularFechas(tomas, "XV", 2025)).toEqual({
      fechaEvento: "2025-03-08", pasoMedianoche: false, fechaFestejo: "2025-03-08", revisar: false,
    });
  });
  it("BODA que pasa medianoche: el festejo es el día de la boda", () => {
    const tomas = [t("2025-03-08", 18), t("2025-03-08", 22), t("2025-03-09", 1)];
    expect(calcularFechas(tomas, "BODA", 2025)).toEqual({
      fechaEvento: "2025-03-08", pasoMedianoche: true, fechaFestejo: "2025-03-08", revisar: false,
    });
  });
  it("las tomas de madrugada no cuentan para el día más frecuente", () => {
    const tomas = [t("2025-03-09", 0), t("2025-03-09", 1), t("2025-03-09", 2), t("2025-03-08", 21)];
    expect(calcularFechas(tomas, "XV", 2025)?.fechaEvento).toBe("2025-03-08");
  });
  it("elige el día más frecuente de las tomas desde las 7", () => {
    const tomas = [t("2025-03-07", 15), t("2025-03-08", 20), t("2025-03-08", 21), t("2025-03-08", 22)];
    expect(calcularFechas(tomas, "BODA", 2025)?.fechaEvento).toBe("2025-03-08");
  });
  it("madrugada de otro día que no es el siguiente no marca pasoMedianoche", () => {
    const tomas = [t("2025-03-08", 20), t("2025-03-08", 21), t("2025-03-10", 3)];
    expect(calcularFechas(tomas, "XV", 2025)?.pasoMedianoche).toBe(false);
  });
  it("cruza fin de mes y de año al sumar un día", () => {
    const tomas = [t("2025-12-31", 22), t("2025-12-31", 23), t("2026-01-01", 1)];
    expect(calcularFechas(tomas, "XV", 2025)).toMatchObject({ fechaFestejo: "2026-01-01", pasoMedianoche: true, revisar: false });
  });
  it("tomas en 4 días distintos: revisar", () => {
    const tomas = [t("2025-03-05", 12), t("2025-03-06", 12), t("2025-03-07", 12), t("2025-03-08", 12), t("2025-03-08", 13)];
    expect(calcularFechas(tomas, "XV", 2025)?.revisar).toBe(true);
  });
  it("tres días seguidos ya es revisar; dos días no", () => {
    expect(calcularFechas([t("2025-03-06", 12), t("2025-03-07", 12), t("2025-03-08", 12)], "BODA", 2025)?.revisar).toBe(true);
    expect(calcularFechas([t("2025-03-08", 22), t("2025-03-09", 1)], "BODA", 2025)?.revisar).toBe(false);
  });
  it("año que difiere en más de 1 del de la galería: revisar", () => {
    const tomas = [t("2022-03-08", 20)];
    expect(calcularFechas(tomas, "XV", 2025)?.revisar).toBe(true);
    expect(calcularFechas(tomas, "XV", 2023)?.revisar).toBe(false);
    expect(calcularFechas(tomas, "XV", null)?.revisar).toBe(false);
  });
  it("sin tomas, o sólo de madrugada: null", () => {
    expect(calcularFechas([], "XV", 2025)).toBeNull();
    expect(calcularFechas([t("2025-03-09", 2)], "XV", 2025)).toBeNull();
  });
});

describe("esFiesta", () => {
  it("XV y BODA comunes son fiesta", () => {
    expect(esFiesta("XV Sofía", "XV")).toBe(true);
    expect(esFiesta("Boda Marilina y Matías", "BODA")).toBe(true);
  });
  it("sesión, pre, previa y book no son fiesta", () => {
    expect(esFiesta("XV Sofía - Sesión", "XV")).toBe(false);
    expect(esFiesta("Pre boda Ana y Luis", "BODA")).toBe(false);
    expect(esFiesta("Previa XV Mora", "XV")).toBe(false);
    expect(esFiesta("Book XV Mora", "XV")).toBe(false);
    expect(esFiesta("Pre XV Mora", "XV")).toBe(false);
  });
  it("otros tipos no son fiesta", () => {
    expect(esFiesta("Cumple de Tomás", "CUMPLE")).toBe(false);
    expect(esFiesta("Sesión newborn", "SESION")).toBe(false);
  });
});

describe("muestraRepartida", () => {
  it("toma n repartidos con la primera y la última", () => {
    const xs = Array.from({ length: 1000 }, (_, i) => i);
    const m = muestraRepartida(xs, 24);
    expect(m).toHaveLength(24);
    expect(m[0]).toBe(0);
    expect(m[23]).toBe(999);
    expect(m.some((x) => x > 400 && x < 600)).toBe(true);
  });
  it("si hay menos que n, devuelve todas", () => {
    expect(muestraRepartida([1, 2, 3], 24)).toEqual([1, 2, 3]);
  });
});
