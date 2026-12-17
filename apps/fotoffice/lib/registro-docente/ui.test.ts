import { describe, expect, it } from "vitest";
import {
  reordenar,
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

describe("reordenar", () => {
  const ids = ["a", "b", "c"];
  it("soltar en el mismo lugar o fuera de la lista no hace nada", () => {
    expect(reordenar(ids, "b", "b")).toBeNull();
    expect(reordenar(ids, "b", null)).toBeNull();
    expect(reordenar(ids, "x", "a")).toBeNull();
  });
  it("mover a sobre c deja b, c, a en la posición 2", () => {
    expect(reordenar(ids, "a", "c")).toEqual({ ids: ["b", "c", "a"], posicion: 2 });
  });
  it("mover c sobre a deja c, a, b en la posición 0", () => {
    expect(reordenar(ids, "c", "a")).toEqual({ ids: ["c", "a", "b"], posicion: 0 });
  });
  it("no modifica la lista original", () => {
    reordenar(ids, "a", "c");
    expect(ids).toEqual(["a", "b", "c"]);
  });
});
