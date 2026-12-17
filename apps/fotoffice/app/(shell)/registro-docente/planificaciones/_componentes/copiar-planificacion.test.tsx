import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../planificacion-actions", () => ({ copiarPlanificacionAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import { CopiarPlanificacion } from "./copiar-planificacion";

const VIEJO = /\bfo-(btn|input|label|helper|alert)|--fo-/;

describe("CopiarPlanificacion", () => {
  it("cerrado es el botón «Hacer una copia» con su ícono", () => {
    const h = renderToStaticMarkup(<CopiarPlanificacion pid="p1" titulo="Historia" />);
    expect(h).toContain("lucide-copy");
    expect(h).toContain("Hacer una copia");
  });

  it("el formulario usa las clases de campo del kit, sin fo-input ni fo-label", () => {
    const fuente = readFileSync(new URL("./copiar-planificacion.tsx", import.meta.url), "utf8");
    expect(fuente).toContain("className={CAMPO}");
    expect(fuente).toContain("ETIQUETA_CAMPO");
    expect(fuente).toContain("maxLength={120}");
    expect(fuente).not.toMatch(VIEJO);
  });
});
