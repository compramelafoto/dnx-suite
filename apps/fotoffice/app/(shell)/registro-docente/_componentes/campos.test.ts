import { describe, expect, it } from "vitest";
import { CAMPO, CAMPO_CORTO } from "./campos";

const RESTO =
  "rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde-campo)] bg-[var(--doc-superficie)] px-2.5 py-1.5 text-[13px] text-[var(--doc-texto)] focus:border-[var(--doc-primario)] focus:outline-none focus:ring-2 focus:ring-[var(--doc-primario-suave)] sm:min-h-0";

describe("clases de campo", () => {
  it("CAMPO ocupa todo el ancho y conserva las mismas clases de siempre", () => {
    expect(CAMPO).toBe(`min-h-10 w-full ${RESTO}`);
  });

  it("CAMPO_CORTO es el mismo campo con ancho fijo, sin depender de reemplazar texto", () => {
    expect(CAMPO_CORTO).toBe(`min-h-10 w-32 ${RESTO}`);
    expect(CAMPO_CORTO).not.toContain("w-full");
  });
});
