import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Las acciones del servidor y el router no se usan al dibujar: se simulan para no cargar la base.
vi.mock("../planificacion-actions", () => ({
  agregarClaseAction: vi.fn(),
  borrarClaseAction: vi.fn(),
  borrarUnidadAction: vi.fn(),
  duplicarClaseAction: vi.fn(),
  guardarUnidadAction: vi.fn(),
  moverClaseAction: vi.fn(),
  moverUnidadAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import { CAMPO } from "../../_componentes/campos";
import { EditorUnidades, ElegirUnidadDestino, type UnidadResumen } from "./editor-unidades";

const clase = (id: string, numero: number, extra: Partial<UnidadResumen["clases"][number]> = {}) => ({
  id,
  numero,
  titulo: `Clase ${id}`,
  temas: "",
  materiales: 0,
  tieneTp: false,
  tieneTarea: false,
  ...extra,
});

const unidades: UnidadResumen[] = [
  { id: "u1", titulo: "La Revolución", descripcion: null, materiales: [], clases: [clase("c1", 1), clase("c2", 2, { tieneTp: true })] },
  { id: "u2", titulo: "Independencia", descripcion: "Objetivos", materiales: [], clases: [] },
];

const dibujar = (puedeEditar: boolean, us = unidades) => renderToStaticMarkup(<EditorUnidades pid="p1" unidades={us} puedeEditar={puedeEditar} />);

describe("EditorUnidades", () => {
  it("con puedeEditar dibuja manijas, Duplicar y Borrar, sin flechas ni <select>", () => {
    const h = dibujar(true);
    expect(h).toContain('aria-label="Arrastrar para reordenar"');
    expect(h).toContain('aria-label="Duplicar"');
    expect(h).toContain('aria-label="Borrar"');
    expect(h).toContain('aria-label="Más acciones"');
    expect(h).not.toContain("↑");
    expect(h).not.toContain("↓");
    expect(h).not.toContain("<select");
    expect(h).not.toMatch(/\bfo-btn\b/);
  });

  it("en el celular Duplicar y Borrar se esconden (siguen visibles desde sm) y el ⋯ está siempre", () => {
    const h = dibujar(true, [{ id: "u1", titulo: "U", descripcion: null, materiales: [], clases: [clase("c1", 1)] }]);
    const contenedor = h.indexOf('class="hidden items-center gap-1 sm:flex"');
    expect(contenedor).toBeGreaterThan(-1);
    expect(h.indexOf('aria-label="Duplicar"')).toBeGreaterThan(contenedor);
    expect(h.indexOf('aria-label="Borrar"')).toBeGreaterThan(contenedor);
    // Con una sola unidad no hay «Mover», pero el ⋯ igual está para Duplicar y Borrar en el celular.
    expect(h).toContain('aria-label="Más acciones"');
  });

  it("sin puedeEditar no dibuja manija, Duplicar, Borrar ni «Más acciones»", () => {
    const h = dibujar(false);
    expect(h).not.toContain("Arrastrar para reordenar");
    expect(h).not.toContain('aria-label="Duplicar"');
    expect(h).not.toContain('aria-label="Borrar"');
    expect(h).not.toContain("Más acciones");
    expect(h).not.toContain("Agregar clase");
  });

  it("una unidad sin clases muestra «Agregar clase» dentro de Vacío", () => {
    const h = dibujar(true);
    const vacio = h.indexOf("border-dashed");
    expect(vacio).toBeGreaterThan(-1);
    expect(h.indexOf("Esta unidad todavía no tiene clases")).toBeGreaterThan(vacio);
    expect(h.indexOf("Agregar clase", vacio)).toBeGreaterThan(vacio);
  });

  it("una clase con TP muestra la etiqueta «TP»", () => {
    expect(dibujar(true)).toContain(">TP<");
    expect(dibujar(false)).toContain(">TP<");
  });

  it("sin unidades muestra Vacío con «Agregar unidad»", () => {
    const h = dibujar(true, []);
    expect(h).toContain("border-dashed");
    expect(h).toContain("Agregar unidad");
  });

  it("un título de clase muy largo va en una línea con el texto completo en title", () => {
    const largo = "B".repeat(150);
    const h = dibujar(true, [{ id: "u1", titulo: "U", descripcion: null, materiales: [], clases: [clase("c1", 1, { titulo: largo })] }]);
    expect(h).toContain(`title="${largo}"`);
    expect(h).toContain("truncate");
  });
});

describe("EditorUnidades con el kit", () => {
  it("«Nueva clase» usa la clase de campo del kit y el archivo no usa fo-input, fo-label ni --fo-", () => {
    const h = dibujar(true);
    expect(h).toContain(`class="${CAMPO}"`);
    expect(h).toMatch(/lucide-plus[^]*Agregar clase/);
    expect(readFileSync(new URL("./editor-unidades.tsx", import.meta.url), "utf8")).not.toMatch(/\bfo-(btn|input|label|helper|alert)|--fo-/);
  });
});

describe("ElegirUnidadDestino", () => {
  it("lista sólo las otras unidades, numeradas, y ofrece Cancelar", () => {
    const h = renderToStaticMarkup(
      <ElegirUnidadDestino unidades={unidades} actual="u1" onElegir={() => {}} onCancelar={() => {}} />,
    );
    expect(h).toContain("Unidad 2: Independencia");
    expect(h).not.toContain("La Revolución");
    expect(h).toContain("Cancelar");
  });
});
