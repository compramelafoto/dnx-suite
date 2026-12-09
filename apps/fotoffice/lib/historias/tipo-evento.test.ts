import { describe, expect, it } from "vitest";
import { adivinarTipoEvento, nombreDelEvento, nombresDePila, type TipoEvento } from "./tipo-evento";

describe("adivinarTipoEvento", () => {
  it.each([
    ["XV Jazmin", "XV"],
    ["XV de Martina", "XV"],
    ["15 Sofi", "XV"],
    ["Quince de Lola", "XV"],
    ["Boda Laura y Diego", "BODA"],
    ["Civil Ana y Pablo", "BODA"],
    ["Casamiento Pérez", "BODA"],
    ["Sofía y Franco", "BODA"],
    ["Cumple 40 Años Juan Palma", "CUMPLE"],
    ["Cumple de Benja", "CUMPLE"],
    ["Cumple 15 de Mora", "CUMPLE"],
    ["Festejo 50 años Marta", "CUMPLE"],
    ["Sesión Guillermina", "SESION"],
    ["Book Mica", "SESION"],
    ["Newborn Bauti", "SESION"],
    ["Bautismo Ciro", "BAUTISMO"],
    ["Comunión Valen", "BAUTISMO"],
    ["Cata de Vinos - Segreto", "OTRO"],
    ["Fotos de Rosa María Gaibazzi", "OTRO"],
    ["Evento 15/03/2026", "OTRO"],
    ["Lote 2015", "OTRO"],
    ["", "OTRO"],
  ])("%s -> %s", (nombre, tipo) => {
    expect(adivinarTipoEvento(nombre)).toBe(tipo);
  });
});

describe("nombresDePila", () => {
  it.each([
    ["Fotos de Rosa María Gaibazzi", "OTRO", "Rosa"],
    ["Cumple 40 Años Juan Palma", "CUMPLE", "Juan"],
    ["Cumple de Benja", "CUMPLE", "Benja"],
    ["XV Jazmin", "XV", "Jazmin"],
    ["XV de Martina Lopez", "XV", "Martina"],
    ["15 Sofi", "XV", "Sofi"],
    ["Sofía y Franco", "BODA", "Sofía y Franco"],
    ["Boda Laura y Diego", "BODA", "Laura y Diego"],
    ["Boda Laura Pérez y Diego Gómez", "BODA", null],
    ["Civil Ana y Pablo", "BODA", "Ana y Pablo"],
    ["Sesión Guillermina", "SESION", "Guillermina"],
    ["Book Mica", "SESION", "Mica"],
    ["Newborn Bauti", "SESION", "Bauti"],
    ["Bautismo Ciro", "BAUTISMO", "Ciro"],
    ["Comunión Valen", "BAUTISMO", "Valen"],
    ["SESIÓN SOFIA GOMEZ", "SESION", "Sofia"],
    ["Fotos de María Verónica Ochoa y Gómez", "OTRO", "María"],
    ["10 Aniversario Marula y Franco", "BODA", "Marula y Franco"],
    ["Boda Agos & Yamil", "BODA", "Agos y Yamil"],
    ["Casamiento Civil Lorena & Sergio", "BODA", "Lorena y Sergio"],
    ["Renata & Ema Boda", "BODA", "Renata y Ema"],
    ["XV Catu & Rochi", "XV", "Catu y Rochi"],
    ["Lara y Guada Fiesta de XV AÑOS", "XV", "Lara y Guada"],
    ["Brenda Y Matias", "BODA", "Brenda y Matias"],
    ["Sesion Pre XV Ema", "XV", "Ema"],
    ["Sesión Pre 15 Nicole", "XV", "Nicole"],
    ["Sesión de fotos Pre XV Mía", "XV", "Mía"],
    ["Agus", "OTRO", "Agus"],
    ["Ximena", "OTRO", "Ximena"],
    ["Petra", "OTRO", "Petra"],
    ["Laura", "OTRO", "Laura"],
    ["Nelly 80", "CUMPLE", "Nelly"],
    ["Tammy 40", "CUMPLE", "Tammy"],
    ["Sesión Mantas para el Mundo", "SESION", null],
    ["FCM", "OTRO", null],
    ["SINERGY", "OTRO", null],
    ["RUANAS!", "OTRO", null],
  ])("%s (%s) -> %s", (nombre, tipo, esperado) => {
    expect(adivinarTipoEvento(nombre)).toBe(tipo);
    expect(nombresDePila(nombre, tipo as TipoEvento)).toBe(esperado);
  });

  it("devuelve null si no hay nombre confiable", () => {
    expect(nombresDePila("Cata de Vinos - Segreto", "OTRO")).toBeNull();
    expect(nombresDePila("XV", "XV")).toBeNull();
    expect(nombresDePila("Cumple 40 Años", "CUMPLE")).toBeNull();
    expect(nombresDePila("", "OTRO")).toBeNull();
    expect(nombresDePila("Familia Gómez", "OTRO")).toBeNull();
    expect(nombresDePila("Lote 2015", "EMPRESA")).toBeNull();
  });

  it("nunca incluye el apellido de «Fotos de Nombre Apellido»", () => {
    const casos: [string, string[], string[]][] = [
      ["Fotos de Rosa María Gaibazzi", ["Rosa"], ["María", "Gaibazzi"]],
      ["Fotos de Juan Pérez", ["Juan"], ["Pérez"]],
      ["Fotos de Lucía Fernández Gómez", ["Lucía"], ["Fernández", "Gómez"]],
    ];
    for (const [nombre, debe, noDebe] of casos) {
      const resultado = nombresDePila(nombre, adivinarTipoEvento(nombre)) ?? "";
      for (const p of debe) expect(resultado).toContain(p);
      for (const p of noDebe) expect(resultado).not.toContain(p);
    }
  });

  it("una boda con un solo nombre no devuelve nada", () => {
    for (const n of ["Casamiento Pérez", "Civil Gomez", "Boda Pérez Gómez"]) {
      expect(adivinarTipoEvento(n)).toBe("BODA");
      expect(nombresDePila(n, "BODA")).toBeNull();
    }
    expect(nombresDePila("Civil Daniela y Juan", "BODA")).toBe("Daniela y Juan");
  });

  it("siglas de hasta 3 letras tras «Fotos de» no son nombre", () => {
    expect(nombresDePila("Fotos de GAP", "OTRO")).toBeNull();
    expect(nombresDePila("Fotos de CAROLINA Priotti", "OTRO")).toBe("Carolina");
    expect(nombresDePila("Fotos de MONICA RODRIGUEZ", "OTRO")).toBe("Monica");
  });

  it("no toma números ni años como nombre", () => {
    expect(nombresDePila("Cumple 2026", "CUMPLE")).toBeNull();
  });
});

describe("nombreDelEvento", () => {
  it.each([
    ["XV Jazmin", "XV", "XV Jazmin"],
    ["Fiesta XV de Orne", "XV", "XV Orne"],
    ["XV Catu & Rochi", "XV", "XV Catu y Rochi"],
    ["Sofía y Franco", "BODA", "Boda de Sofía y Franco"],
    ["Boda Agos & Yamil", "BODA", "Boda de Agos y Yamil"],
    ["Cumple 40 Años Juan Palma", "CUMPLE", "Cumple Juan"],
    ["Bautismo Gianni", "BAUTISMO", "Bautismo Gianni"],
    ["Comunión Eloy", "BAUTISMO", "Comunión Eloy"],
    ["Sesión Guillermina", "SESION", "Sesión Guillermina"],
    ["Fotos de Rosa María Gaibazzi", "OTRO", "Rosa"],
    ["Casamiento Pérez", "BODA", null],
    ["Fiesta XV", "XV", null],
    ["Cata de Vinos - Segreto", "OTRO", null],
    ["Lote 2015", "EMPRESA", null],
  ])("%s (%s) -> %s", (nombre, tipo, esperado) => {
    expect(nombreDelEvento(nombre, tipo as TipoEvento)).toBe(esperado);
  });

  it("Fiesta XV se reconoce como XV y no muestra sólo la palabra", () => {
    expect(adivinarTipoEvento("Fiesta XV")).toBe("XV");
  });
});
