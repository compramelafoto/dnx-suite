import { describe, expect, it } from "vitest";
import { SEGUNDOS_POR_DIAPOSITIVA, idsAPrecargar, siguienteIndice } from "./presentacion-diapositivas";

describe("presentación de diapositivas", () => {
  it("dura 4 segundos por foto", () => {
    expect(SEGUNDOS_POR_DIAPOSITIVA).toBe(4);
  });

  it("siguienteIndice avanza y vuelve a 0 al final", () => {
    expect(siguienteIndice(4, 5)).toBe(0);
    expect(siguienteIndice(1, 5)).toBe(2);
    expect(siguienteIndice(0, 1)).toBe(0);
    expect(siguienteIndice(0, 0)).toBe(0);
  });

  it("idsAPrecargar toma las próximas en forma circular, sin repetir ni incluir la actual", () => {
    expect(idsAPrecargar(4, ["a", "b", "c", "d", "e"])).toEqual(["a", "b", "c"]);
    expect(idsAPrecargar(0, ["a", "b", "c", "d", "e"])).toEqual(["b", "c", "d"]);
    expect(idsAPrecargar(0, ["a"])).toEqual([]);
    expect(idsAPrecargar(0, ["a", "b"])).toEqual(["b"]);
    expect(idsAPrecargar(0, [])).toEqual([]);
  });
});
