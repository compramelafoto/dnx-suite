import { describe, expect, it } from "vitest";
import {
  cercaDelLimite,
  colorAvatar,
  iniciales,
  posicionDestino,
  tipoDeClase,
} from "./ui";

const PALETA = [
  { fondo: "#ccfbf1", texto: "#0f766e" },
  { fondo: "#ffe4e6", texto: "#be123c" },
  { fondo: "#fef3c7", texto: "#b45309" },
  { fondo: "#e0f2fe", texto: "#0369a1" },
  { fondo: "#f5f5f4", texto: "#57534e" },
];

describe("tipoDeClase", () => {
  it("el TP gana sobre la tarea", () => {
    expect(tipoDeClase({ tieneTp: true, tieneTarea: true })).toBe("TP");
  });
  it("con tarea y sin TP es TAREA", () => {
    expect(tipoDeClase({ tieneTp: false, tieneTarea: true })).toBe("TAREA");
  });
  it("sin ninguno es CLASE", () => {
    expect(tipoDeClase({ tieneTp: false, tieneTarea: false })).toBe("CLASE");
  });
});

describe("iniciales", () => {
  it("toma la primera letra de cada parte de «Apellido, Nombre»", () => {
    expect(iniciales("ALONSO AVILA, GERARDO ALDAHIR")).toBe("AG");
  });
  it("sin coma usa la primera y la última palabra", () => {
    expect(iniciales("Gerardo Alonso")).toBe("GA");
  });
  it("devuelve ? si está vacío o en blanco", () => {
    expect(iniciales("  ")).toBe("?");
    expect(iniciales("")).toBe("?");
  });
  it("una sola palabra da una sola letra", () => {
    expect(iniciales("gerardo")).toBe("G");
  });
});

describe("colorAvatar", () => {
  it("es determinista", () => {
    expect(colorAvatar("X")).toEqual(colorAvatar("X"));
  });
  it("siempre sale de la paleta fija", () => {
    for (const n of ["X", "Ana", "ALONSO AVILA, GERARDO", "", "Zoé"]) {
      expect(PALETA).toContainEqual(colorAvatar(n));
    }
  });
  it("ignora mayúsculas y espacios de los bordes", () => {
    expect(colorAvatar("  Ana ")).toEqual(colorAvatar("ana"));
  });
});

describe("cercaDelLimite", () => {
  it("es verdadero desde el 80 %", () => {
    expect(cercaDelLimite(12, 15)).toBe(true);
  });
  it("es falso por debajo del 80 %", () => {
    expect(cercaDelLimite(11, 15)).toBe(false);
  });
  it("es falso sin límite", () => {
    expect(cercaDelLimite(3, null)).toBe(false);
  });
});

describe("posicionDestino", () => {
  it("devuelve el índice de destino hacia abajo", () => {
    expect(posicionDestino(["a", "b", "c"], "a", "c")).toBe(2);
  });
  it("devuelve el índice de destino hacia arriba", () => {
    expect(posicionDestino(["a", "b", "c"], "c", "a")).toBe(0);
  });
  it("devuelve null al soltar en el mismo lugar", () => {
    expect(posicionDestino(["a", "b"], "a", "a")).toBeNull();
  });
  it("devuelve null al soltar fuera de la lista", () => {
    expect(posicionDestino(["a", "b"], "a", null)).toBeNull();
  });
  it("devuelve null si algún id no está en la lista", () => {
    expect(posicionDestino(["a", "b"], "z", "a")).toBeNull();
    expect(posicionDestino(["a", "b"], "a", "z")).toBeNull();
  });
});
