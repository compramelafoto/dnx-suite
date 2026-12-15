import { describe, expect, it } from "vitest";
import { mensajeDeErrorPlan } from "./plan-errores";

describe("mensajeDeErrorPlan", () => {
  it("traduce los códigos internos a un texto en castellano", () => {
    expect(mensajeDeErrorPlan(new Error("NO_EXISTE"))).toMatch(/ya no existe/);
    expect(mensajeDeErrorPlan(new Error("ULTIMA_UNIDAD"))).toMatch(/al menos una unidad/);
    expect(mensajeDeErrorPlan(new Error("ARCHIVADO"))).toMatch(/archivado/);
  });

  it("deja pasar los mensajes que el servidor escribe para el docente", () => {
    expect(mensajeDeErrorPlan(new Error("Falta el título."))).toBe("Falta el título.");
    const tp = "El TP modelo no es válido: necesita un título y de 1 a 10 consignas.";
    expect(mensajeDeErrorPlan(new Error(tp))).toBe(tp);
  });

  it("nunca muestra un error técnico ni un código desconocido", () => {
    for (const e of [new Error("Invalid `prisma.docentePlanClase.update()` invocation"), new Error("OTRO_CODIGO"), "texto suelto", null]) {
      const m = mensajeDeErrorPlan(e);
      expect(m).toBe("No se pudo guardar. Probá de nuevo en un momento.");
    }
  });
});
