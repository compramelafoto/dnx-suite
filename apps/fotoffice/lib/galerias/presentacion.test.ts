import { describe, expect, it } from "vitest";
import {
  ESTILOS_GRILLA,
  ESTILOS_PORTADA,
  estiloGrillaDe,
  estiloPortadaDe,
  posicionDeFoco,
  temaDePortada,
  validarPresentacion,
} from "./presentacion";

describe("estilos", () => {
  it("lee lo conocido y lo desconocido cae al valor por defecto", () => {
    expect(estiloPortadaDe("NOCHE")).toBe("NOCHE");
    expect(estiloPortadaDe("otra")).toBe("TAPA");
    expect(estiloPortadaDe(null)).toBe("TAPA");
    expect(estiloGrillaDe("RELATO")).toBe("RELATO");
    expect(estiloGrillaDe("otra")).toBe("JUSTIFICADA");
    expect(ESTILOS_PORTADA).toHaveLength(4);
    expect(ESTILOS_GRILLA).toHaveLength(3);
  });
  it("sólo NOCHE es oscuro", () => {
    expect(temaDePortada("NOCHE")).toBe("oscuro");
    expect(temaDePortada("MARCO")).toBe("claro");
  });
});

describe("posicionDeFoco", () => {
  it("centra si no hay foco y usa porcentajes con hasta dos decimales", () => {
    expect(posicionDeFoco(null)).toBe("50% 50%");
    expect(posicionDeFoco({ x: 0.465, y: 0.38 })).toBe("46.5% 38%");
  });
});

describe("validarPresentacion", () => {
  it("acepta datos válidos", () => {
    expect(validarPresentacion({ coverStyle: "MARCO", gridStyle: "RELATO", foco: null })).toEqual({
      ok: true,
      valor: { coverStyle: "MARCO", gridStyle: "RELATO", foco: null },
    });
    expect(validarPresentacion({ coverStyle: "TAPA", gridStyle: "CUADRADA", foco: { x: 0, y: 1 } }).ok).toBe(true);
  });
  it("rechaza portada, grilla o foco inválidos", () => {
    expect(validarPresentacion({ coverStyle: "X", gridStyle: "RELATO", foco: null })).toEqual({ ok: false, error: "Elegí una portada válida." });
    expect(validarPresentacion({ coverStyle: "TAPA", gridStyle: "X", foco: null })).toEqual({ ok: false, error: "Elegí una grilla válida." });
    expect(validarPresentacion({ coverStyle: "TAPA", gridStyle: "CUADRADA", foco: { x: 1.2, y: 0 } })).toEqual({ ok: false, error: "El punto de foco no es válido." });
    expect(validarPresentacion({ coverStyle: "TAPA", gridStyle: "CUADRADA", foco: { x: NaN, y: 0 } }).ok).toBe(false);
    expect(validarPresentacion(null).ok).toBe(false);
  });
});
