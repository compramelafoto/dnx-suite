import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../planificacion-actions", () => ({
  agregarMaterialTextoAction: vi.fn(),
  borrarMaterialAction: vi.fn(),
  confirmarSubidaMaterialAction: vi.fn(),
  pedirSubidaMaterialAction: vi.fn(),
}));

import { Materiales } from "./materiales";

const VIEJO = /\bfo-(btn|input|label|helper|alert)|--fo-/;

describe("Materiales", () => {
  it("el alta usa campos del kit, conserva el accept del archivo y «Subir» lleva su ícono", () => {
    const h = renderToStaticMarkup(<Materiales pid="p1" destino={{ claseId: "c1" }} materiales={[]} puedeEditar />);
    expect(h).toContain('accept="application/pdf,image/jpeg,image/png,image/webp"');
    expect(h).toContain("PDF hasta 20 MB o imagen (JPG, PNG, WebP) hasta 8 MB.");
    expect(h).toMatch(/lucide-upload[^]*Subir/);
    expect(h).toContain("Todavía no hay material en esta clase");
    expect(h).not.toMatch(VIEJO);
  });

  it("con un material, el borrado es el cesto rojo del kit", () => {
    const h = renderToStaticMarkup(
      <Materiales
        pid="p1"
        destino={{ claseId: "c1" }}
        puedeEditar
        materiales={[{ id: "m1", tipo: "ENLACE", titulo: "Mapa", nombreArchivo: null, mime: null, tamano: null, url: "https://ejemplo.org", referencia: null }]}
      />,
    );
    expect(h).toContain('aria-label="Borrar"');
    expect(h).toContain("lucide-trash2");
  });

  it("el archivo no usa clases ni colores viejos", () => {
    expect(readFileSync(new URL("./materiales.tsx", import.meta.url), "utf8")).not.toMatch(VIEJO);
  });
});
