import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../../biblioteca/biblioteca-actions", () => ({ publicarVersionAction: vi.fn() }));
vi.mock("../../../biblioteca/_componentes/botones-version", () => ({ EnlaceParaCopiar: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import { CAMPO } from "../../../_componentes/campos";
import { PublicarVersion } from "./publicar-version";

const VIEJO = /\bfo-(btn|input|label|helper|alert)|--fo-/;

describe("PublicarVersion", () => {
  const h = renderToStaticMarkup(
    <PublicarVersion pid="p1" autorInicial="Belén" descripcionInicial="" archivos={[{ id: "a1", titulo: "Guía", nombreArchivo: "guia.pdf", clase: "Clase 1" }]} />,
  );

  it("conserva los campos, las opciones y «Publicar» con su ícono, con las clases del kit", () => {
    expect(h.split(`class="${CAMPO}"`).length - 1).toBe(2);
    expect(h.match(/name="visibilidad"/g)).toHaveLength(2);
    expect(h).toContain("Es material mío o de uso libre");
    expect(h).toContain("Mantener también las versiones anteriores");
    expect(h).toMatch(/lucide-upload[^]*Publicar/);
    expect(h).not.toMatch(VIEJO);
  });

  it("las opciones se tocan con la fila entera (40 px en el celular)", () => {
    expect(h.match(/<label class="flex min-h-10 items-start/g)).toHaveLength(4);
  });

  it("el archivo no usa clases ni colores viejos", () => {
    expect(readFileSync(new URL("./publicar-version.tsx", import.meta.url), "utf8")).not.toMatch(VIEJO);
  });
});
