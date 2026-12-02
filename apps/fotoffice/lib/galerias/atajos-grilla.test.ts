import { describe, expect, it } from "vitest";
import { esFlecha, primeraVisible, vecinoEnGrilla, type Rect } from "./atajos-grilla";

const r = (left: number, top: number, width = 100, height = 100): Rect => ({ left, top, width, height });

// Cuadrada de 3 columnas: 0 1 2 / 3 4 5 / 6 7
const cuadrada = [r(0, 0), r(110, 0), r(220, 0), r(0, 110), r(110, 110), r(220, 110), r(0, 220), r(110, 220)];

describe("vecinoEnGrilla", () => {
  it("← y → siguen el orden y pasan de una fila a la otra", () => {
    expect(vecinoEnGrilla(cuadrada, 0, "ArrowRight")).toBe(1);
    expect(vecinoEnGrilla(cuadrada, 2, "ArrowRight")).toBe(3);
    expect(vecinoEnGrilla(cuadrada, 3, "ArrowLeft")).toBe(2);
  });

  it("en los bordes no hay a dónde ir", () => {
    expect(vecinoEnGrilla(cuadrada, 0, "ArrowLeft")).toBeNull();
    expect(vecinoEnGrilla(cuadrada, 7, "ArrowRight")).toBeNull();
    expect(vecinoEnGrilla(cuadrada, 1, "ArrowUp")).toBeNull();
    expect(vecinoEnGrilla(cuadrada, 6, "ArrowDown")).toBeNull();
    expect(vecinoEnGrilla([], 0, "ArrowRight")).toBeNull();
    expect(vecinoEnGrilla(cuadrada, 99, "ArrowRight")).toBeNull();
  });

  it("↑ y ↓ van a la misma columna de la fila vecina", () => {
    expect(vecinoEnGrilla(cuadrada, 1, "ArrowDown")).toBe(4);
    expect(vecinoEnGrilla(cuadrada, 4, "ArrowDown")).toBe(7);
    expect(vecinoEnGrilla(cuadrada, 4, "ArrowUp")).toBe(1);
  });

  it("↓ desde una columna que en la última fila no existe va a la más cercana", () => {
    expect(vecinoEnGrilla(cuadrada, 5, "ArrowDown")).toBe(7);
  });

  it("justificada: filas de anchos distintos, elige el centro más cercano y no saltea filas", () => {
    // Fila 1: una ancha y una angosta. Fila 2: tres. Fila 3: una.
    const just = [r(0, 0, 400, 140), r(406, 0, 150, 140), r(0, 146, 180, 140), r(186, 146, 180, 140), r(372, 146, 184, 140), r(0, 292, 556, 140)];
    expect(vecinoEnGrilla(just, 1, "ArrowDown")).toBe(4);
    expect(vecinoEnGrilla(just, 0, "ArrowDown")).toBe(3);
    expect(vecinoEnGrilla(just, 3, "ArrowUp")).toBe(0);
    expect(vecinoEnGrilla(just, 2, "ArrowDown")).toBe(5);
    expect(vecinoEnGrilla(just, 5, "ArrowUp")).toBe(3);
  });

  it("relato: una foto por fila, ↓ es la siguiente aunque haya un título en el medio", () => {
    const relato = [r(0, 0, 600, 400), r(0, 420, 600, 400), r(0, 900, 600, 400)];
    expect(vecinoEnGrilla(relato, 0, "ArrowDown")).toBe(1);
    expect(vecinoEnGrilla(relato, 1, "ArrowDown")).toBe(2);
    expect(vecinoEnGrilla(relato, 2, "ArrowUp")).toBe(1);
  });
});

describe("vecinoEnGrilla en el trío del relato (una grande y dos chicas apiladas al costado)", () => {
  // Grande: 2 columnas × 2 filas. Chicas: arriba y abajo a la derecha. Debajo, una foto ancha.
  const trio = [r(0, 0, 400, 300), r(406, 0, 194, 147), r(406, 153, 194, 147), r(0, 306, 600, 300)];
  it("↓ desde la chica de arriba va a la de abajo, no a la grande", () => {
    expect(vecinoEnGrilla(trio, 1, "ArrowDown")).toBe(2);
  });
  it("↑ desde la chica de abajo va a la de arriba", () => {
    expect(vecinoEnGrilla(trio, 2, "ArrowUp")).toBe(1);
  });
  it("↓ desde la grande y desde la chica de abajo va a la foto siguiente; ↑ desde la grande no tiene a dónde ir", () => {
    expect(vecinoEnGrilla(trio, 0, "ArrowDown")).toBe(3);
    expect(vecinoEnGrilla(trio, 2, "ArrowDown")).toBe(3);
    expect(vecinoEnGrilla(trio, 0, "ArrowUp")).toBeNull();
  });
  it("↑ desde la foto de abajo vuelve al trío, a la más cercana en horizontal", () => {
    expect(vecinoEnGrilla(trio, 3, "ArrowUp")).toBe(0);
  });
});

describe("primeraVisible", () => {
  it("la primera que asoma en la pantalla, aunque sea en parte", () => {
    const filas = [r(0, -300), r(0, -50), r(0, 200)];
    expect(primeraVisible(filas, 700)).toBe(1);
  });
  it("si ninguna se ve, la primera; sin fotos, ninguna", () => {
    expect(primeraVisible([r(0, 900)], 700)).toBe(0);
    expect(primeraVisible([], 700)).toBeNull();
  });
});

it("esFlecha reconoce sólo las cuatro flechas", () => {
  expect(esFlecha("ArrowUp")).toBe(true);
  expect(esFlecha(" ")).toBe(false);
});
