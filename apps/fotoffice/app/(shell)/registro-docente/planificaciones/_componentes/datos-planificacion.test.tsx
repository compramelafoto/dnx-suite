import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../planificacion-actions", () => ({ crearPlanificacionAction: vi.fn(), editarPlanificacionAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import { CAMPO } from "../../_componentes/campos";
import { DatosPlanificacion } from "./datos-planificacion";

const VIEJO = /\bfo-(btn|input|label|helper|alert)|--fo-/;

describe("DatosPlanificacion", () => {
  it("al editar, los cinco campos (con el nivel) usan la clase del kit y «Guardar ahora» tiene ícono", () => {
    const h = renderToStaticMarkup(
      <DatosPlanificacion pid="p1" inicial={{ titulo: "Historia 4°", materia: "Historia", anio: "4°", nivel: "SECUNDARIO", descripcion: null }} />,
    );
    expect(h.split(`class="${CAMPO}"`).length - 1).toBe(5);
    expect(h).toContain(`<select class="${CAMPO}">`);
    expect(h).toMatch(/lucide-save[^]*Guardar ahora/);
    expect(h).not.toMatch(VIEJO);
  });

  it("nueva: «Crear planificación» con el ícono de sumar", () => {
    const h = renderToStaticMarkup(<DatosPlanificacion />);
    expect(h).toMatch(/lucide-plus[^]*Crear planificación/);
    expect(h).not.toMatch(VIEJO);
  });

  it("el archivo no usa clases ni colores viejos", () => {
    expect(readFileSync(new URL("./datos-planificacion.tsx", import.meta.url), "utf8")).not.toMatch(VIEJO);
  });
});
