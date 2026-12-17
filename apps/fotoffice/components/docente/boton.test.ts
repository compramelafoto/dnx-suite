import { describe, expect, it } from "vitest";
import { claseBoton } from "./boton";

describe("claseBoton", () => {
  it("da la forma común y el color de cada variante, sin fo-btn", () => {
    const secundario = claseBoton("secundario");
    expect(secundario).toContain("min-h-10");
    expect(secundario).toContain("border-[var(--doc-borde-campo)]");
    expect(claseBoton("primario")).toContain("bg-[var(--doc-primario)]");
    expect(claseBoton("peligro")).toContain("bg-[var(--doc-peligro)]");
    expect(secundario).not.toMatch(/\bfo-btn\b/);
  });

  it("agrega las clases extra al final", () => {
    expect(claseBoton("primario", "w-full").endsWith("w-full")).toBe(true);
  });
});
