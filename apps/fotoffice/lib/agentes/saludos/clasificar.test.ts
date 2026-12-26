import { describe, expect, it } from "vitest";
import { clasificarEvento, fechaDelSaludo, numeroDelSaludo } from "./clasificar";

describe("clasificarEvento (nombres reales de trabajos de DNX)", () => {
  it("XV por «XV», por un 15 suelto o por «quince»", () => {
    expect(clasificarEvento("XV de Orne · Proof 2018")).toBe("XV");
    expect(clasificarEvento("Fotografía o Video de Cumpleaños de 15 - Video Backstage")).toBe("XV");
    expect(clasificarEvento("Fiesta de quince de Lucre")).toBe("XV");
    expect(clasificarEvento("Quinceañera Martina")).toBe("XV");
  });

  it("BODA por «boda», «casamiento», «civil» o «aniversario»", () => {
    expect(clasificarEvento("Boda Sofía y Franco")).toBe("BODA");
    expect(clasificarEvento("10 Aniversario Marula y Franco")).toBe("BODA");
    expect(clasificarEvento("Casamiento Ana y Luis")).toBe("BODA");
    expect(clasificarEvento("Civil de Pía y Tomás")).toBe("BODA");
  });

  it("un 15 seguido de «de <mes>» o de «:» es una fecha o una hora, no un XV", () => {
    expect(clasificarEvento("Casamiento Ana y Luis - 15 de noviembre")).toBe("BODA");
    expect(clasificarEvento("Boda 15:00 hs")).toBe("BODA");
    expect(clasificarEvento("Boda el 15 de Setiembre")).toBe("BODA");
    expect(clasificarEvento("Cumpleaños de 15")).toBe("XV");
    expect(clasificarEvento("XV de Orne")).toBe("XV");
    expect(clasificarEvento("Fiesta de 15 de Lola")).toBe("XV");
  });

  it("si están las dos, gana XV", () => {
    expect(clasificarEvento("Boda y XV en el mismo salón")).toBe("XV");
  });

  it("lo que no reconoce: null (un 15 dentro de una fecha o de otro número no cuenta)", () => {
    expect(clasificarEvento("Ffiesta sorpresa cumple de 78 años de una abuela")).toBeNull();
    expect(clasificarEvento("Bautismo 15/03/2019")).toBeNull();
    expect(clasificarEvento("Sesión 2015")).toBeNull();
    expect(clasificarEvento("")).toBeNull();
  });
});

describe("fechaDelSaludo", () => {
  it("mismo día y mes en ese año; el 29/02 cae el 28/02 en los años comunes", () => {
    expect(fechaDelSaludo("2020-12-25", 2026)).toBe("2026-12-25");
    expect(fechaDelSaludo("2020-02-29", 2027)).toBe("2027-02-28");
    expect(fechaDelSaludo("2020-02-29", 2028)).toBe("2028-02-29");
  });
});

describe("numeroDelSaludo", () => {
  it("boda: los años de casados; XV: 15 más los años pasados", () => {
    expect(numeroDelSaludo("BODA", "2016-05-10", 2026)).toBe(10);
    expect(numeroDelSaludo("XV", "2020-12-25", 2026)).toBe(21);
  });
});
