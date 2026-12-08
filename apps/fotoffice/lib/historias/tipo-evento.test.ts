import { describe, expect, it } from "vitest";
import { adivinarTipoEvento, nombreParaHistoria, type TipoEvento } from "./tipo-evento";
import { fraseDelDia } from "./frases";

const TIPOS: TipoEvento[] = ["XV", "BODA", "CUMPLE", "SESION", "BAUTISMO", "EMPRESA", "OTRO"];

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

describe("nombreParaHistoria", () => {
  it.each([
    ["Fotos de Rosa María Gaibazzi", "OTRO", "Rosa"],
    ["Cumple 40 Años Juan Palma", "CUMPLE", "Juan"],
    ["Cumple de Benja", "CUMPLE", "Benja"],
    ["XV Jazmin", "XV", "XV de Jazmin"],
    ["XV de Martina Lopez", "XV", "XV de Martina"],
    ["15 Sofi", "XV", "XV de Sofi"],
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
    ["XV Catu & Rochi", "XV", "XV de Catu y Rochi"],
    ["Lara y Guada Fiesta de XV AÑOS", "XV", "XV de Lara y Guada"],
    ["Brenda Y Matias", "BODA", "Brenda y Matias"],
    ["Sesion Pre XV Ema", "XV", "XV de Ema"],
    ["Sesión Pre 15 Nicole", "XV", "XV de Nicole"],
    ["Sesión de fotos Pre XV Mía", "XV", "XV de Mía"],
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
    expect(nombreParaHistoria(nombre, tipo as TipoEvento)).toBe(esperado);
  });

  it("devuelve null si no hay nombre confiable", () => {
    expect(nombreParaHistoria("Cata de Vinos - Segreto", "OTRO")).toBeNull();
    expect(nombreParaHistoria("XV", "XV")).toBeNull();
    expect(nombreParaHistoria("Cumple 40 Años", "CUMPLE")).toBeNull();
    expect(nombreParaHistoria("", "OTRO")).toBeNull();
    expect(nombreParaHistoria("Familia Gómez", "OTRO")).toBeNull();
    expect(nombreParaHistoria("Lote 2015", "EMPRESA")).toBeNull();
  });

  it("nunca incluye el apellido de «Fotos de Nombre Apellido»", () => {
    const casos: [string, string[], string[]][] = [
      ["Fotos de Rosa María Gaibazzi", ["Rosa"], ["María", "Gaibazzi"]],
      ["Fotos de Juan Pérez", ["Juan"], ["Pérez"]],
      ["Fotos de Lucía Fernández Gómez", ["Lucía"], ["Fernández", "Gómez"]],
    ];
    for (const [nombre, debe, noDebe] of casos) {
      const resultado = nombreParaHistoria(nombre, adivinarTipoEvento(nombre)) ?? "";
      for (const p of debe) expect(resultado).toContain(p);
      for (const p of noDebe) expect(resultado).not.toContain(p);
    }
  });

  it("una boda con un solo nombre no devuelve nada", () => {
    for (const n of ["Casamiento Pérez", "Civil Gomez", "Boda Pérez Gómez"]) {
      expect(adivinarTipoEvento(n)).toBe("BODA");
      expect(nombreParaHistoria(n, "BODA")).toBeNull();
    }
    expect(nombreParaHistoria("Civil Daniela y Juan", "BODA")).toBe("Daniela y Juan");
  });

  it("siglas de hasta 3 letras tras «Fotos de» no son nombre", () => {
    expect(nombreParaHistoria("Fotos de GAP", "OTRO")).toBeNull();
    expect(nombreParaHistoria("Fotos de CAROLINA Priotti", "OTRO")).toBe("Carolina");
    expect(nombreParaHistoria("Fotos de MONICA RODRIGUEZ", "OTRO")).toBe("Monica");
  });

  it("no toma números ni años como nombre", () => {
    expect(nombreParaHistoria("Cumple 2026", "CUMPLE")).toBeNull();
  });
});

describe("fraseDelDia", () => {
  it.each(TIPOS)("tipo %s tiene al menos 8 frases cortas y sin signos raros", (tipo) => {
    const vistas = new Set<string>();
    for (let i = 0; i < 200; i++) vistas.add(fraseDelDia(tipo, i));
    expect(vistas.size).toBeGreaterThanOrEqual(8);
    for (const f of vistas) {
      expect(f.length).toBeGreaterThan(0);
      expect(f.length).toBeLessThanOrEqual(40);
      expect(f).not.toMatch(/[¿?]/);
      expect(f).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });

  it("es determinista y tolera semillas negativas", () => {
    expect(fraseDelDia("XV", 7)).toBe(fraseDelDia("XV", 7));
    expect(fraseDelDia("BODA", -3).length).toBeGreaterThan(0);
    expect(fraseDelDia("OTRO", -1)).toBe(fraseDelDia("OTRO", -1));
  });
});
