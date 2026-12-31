import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RenglonesToma } from "./renglones-toma";

describe("RenglonesToma", () => {
  it("usa el gris del kit (con respaldo para la página del alumno, que no tiene los tokens)", () => {
    const h = renderToStaticMarkup(<RenglonesToma datos={{ tiempo: "1/250", iso: 400 }} />);
    expect(h).toContain("text-[var(--doc-texto-2,#78716c)]");
    expect(h).toContain("<li>");
  });

  it("sin datos no dibuja nada", () => {
    expect(renderToStaticMarkup(<RenglonesToma datos={null} />)).toBe("");
  });

  it("el archivo no usa colores viejos", () => {
    expect(readFileSync(new URL("./renglones-toma.tsx", import.meta.url), "utf8")).not.toMatch(/--fo-/);
  });
});
