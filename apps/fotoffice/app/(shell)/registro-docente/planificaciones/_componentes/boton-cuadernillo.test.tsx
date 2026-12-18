import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { claseBoton } from "@/components/docente/boton";
import { BotonCuadernillo } from "./boton-cuadernillo";

const VIEJO = /\bfo-(btn|input|label|helper|alert)|--fo-/;

describe("BotonCuadernillo", () => {
  it("por defecto se ve como el botón secundario del kit, con el ícono de descarga", () => {
    const h = renderToStaticMarkup(<BotonCuadernillo href="/x/cuadernillo" texto="Descargar cuadernillo completo (PDF)" />);
    expect(h).toContain(`class="${claseBoton("secundario")}"`);
    expect(h).toContain("lucide-download");
    expect(h).toContain("Descargar cuadernillo completo (PDF)");
    expect(h).not.toMatch(VIEJO);
  });

  it("el error usa el tono peligro del kit", () => {
    const fuente = readFileSync(new URL("./boton-cuadernillo.tsx", import.meta.url), "utf8");
    expect(fuente).toContain("text-[var(--doc-peligro)]");
    expect(fuente).not.toMatch(VIEJO);
  });
});
