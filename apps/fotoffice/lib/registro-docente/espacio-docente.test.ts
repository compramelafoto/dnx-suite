import { describe, expect, it } from "vitest";
import { esEspacioSoloDocente, MODULOS_COMPATIBLES_CON_DOCENTE } from "./espacio-docente";

describe("esEspacioSoloDocente", () => {
  it("con registro docente y sitio web en MANAGE, y el resto en NONE, es un espacio solo docente", () => {
    expect(esEspacioSoloDocente({ "registro-docente": "MANAGE", website: "MANAGE", sales: "NONE", members: "NONE" })).toBe(true);
  });

  it("si además ve Ventas, ya no es solo docente", () => {
    expect(esEspacioSoloDocente({ "registro-docente": "MANAGE", website: "MANAGE", sales: "VIEW", members: "NONE" })).toBe(false);
  });

  it("sin el registro docente no es un espacio docente", () => {
    expect(esEspacioSoloDocente({ "registro-docente": "NONE", website: "MANAGE" })).toBe(false);
    expect(esEspacioSoloDocente({})).toBe(false);
  });

  it("alcanza con ver el registro docente, y el sitio web es el único módulo compatible", () => {
    expect(esEspacioSoloDocente({ "registro-docente": "VIEW" })).toBe(true);
    expect(MODULOS_COMPATIBLES_CON_DOCENTE).toEqual(["website"]);
  });
});
