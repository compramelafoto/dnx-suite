import { describe, expect, it } from "vitest";
import { cumple, deFrente, ladoDelGiro, ordenAlAzar, posicionNariz, type Punto } from "./gestos";

function cara(nariz: number): Punto[] {
  const p: Punto[] = Array.from({ length: 468 }, () => ({ x: 0.5, y: 0.5 }));
  p[234] = { x: 0.3, y: 0.5 };
  p[454] = { x: 0.7, y: 0.5 };
  p[1] = { x: 0.3 + 0.4 * nariz, y: 0.5 };
  return p;
}

describe("gestos", () => {
  it("mide la posición de la nariz entre los costados", () => {
    expect(posicionNariz(cara(0.5))).toBeCloseTo(0.5);
    expect(posicionNariz(cara(0.2))).toBeCloseTo(0.2);
    expect(posicionNariz([])).toBeNull();
  });
  it("reconoce de frente y cada giro", () => {
    expect(deFrente({ caras: 1, nariz: 0.52, parpadeo: 0 })).toBe(true);
    expect(deFrente({ caras: 1, nariz: 0.52, parpadeo: 0.8 })).toBe(false);
    expect(ladoDelGiro({ caras: 1, nariz: 0.2, parpadeo: 0 })).toBe(-1);
    expect(ladoDelGiro({ caras: 1, nariz: 0.8, parpadeo: 0 })).toBe(1);
    expect(ladoDelGiro({ caras: 2, nariz: 0.8, parpadeo: 0 })).toBe(0);
  });
  it("el segundo giro tiene que ser hacia el otro lado", () => {
    const izquierdaImagen = { caras: 1, nariz: 0.2, parpadeo: 0 };
    expect(cumple("derecha", izquierdaImagen, null)).toBe(true);
    expect(cumple("izquierda", izquierdaImagen, -1)).toBe(false);
    expect(cumple("izquierda", { caras: 1, nariz: 0.8, parpadeo: 0 }, -1)).toBe(true);
  });
  it("el parpadeo pide ojos cerrados mirando más o menos de frente", () => {
    expect(cumple("parpadeo", { caras: 1, nariz: 0.5, parpadeo: 0.9 }, null)).toBe(true);
    expect(cumple("parpadeo", { caras: 1, nariz: 0.5, parpadeo: 0.2 }, null)).toBe(false);
    expect(cumple("parpadeo", { caras: 1, nariz: 0.9, parpadeo: 0.9 }, null)).toBe(false);
  });
  it("mezcla los tres gestos sin repetir", () => {
    const orden = ordenAlAzar(() => 0.99);
    expect([...orden].sort()).toEqual(["derecha", "izquierda", "parpadeo"]);
  });
});
