import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../planificacion-actions", () => ({ guardarClaseAction: vi.fn() }));

import { CAMPO } from "../../_componentes/campos";
import { EditorClase, type ClaseEditable } from "./editor-clase";

const VIEJO = /\bfo-(btn|input|label|helper|alert)|--fo-/;

const clase: ClaseEditable = {
  id: "c1",
  unidadId: "u1",
  titulo: "La Revolución de Mayo",
  temas: "Cabildo abierto",
  tarea: null,
  paraTraer: "Cartulina",
  tpModelo: { titulo: "TP 1", consignas: [{ texto: "Investigar", peso: 100 }] },
  notasPrivadas: null,
};

const dibujar = (puedeEditar: boolean) => renderToStaticMarkup(<EditorClase pid="p1" clase={clase} puedeEditar={puedeEditar} />);

describe("EditorClase", () => {
  it("todos los campos usan la clase de campo del kit, incluido «Materiales para traer a clase»", () => {
    const h = dibujar(true);
    expect(h).toContain("Materiales para traer a clase");
    expect(h).toContain(">Cartulina</textarea>");
    expect(h).toContain("se les avisa en su panel desde la clase anterior");
    // Título, Temas, Tarea, Materiales, Título del TP, Consigna, Peso y Mis notas.
    expect(h.split(`class="${CAMPO}"`).length - 1).toBe(8);
    expect(h).not.toMatch(VIEJO);
  });

  it("«Guardar ahora» lleva el ícono de guardar; «Agregar consigna», el de sumar", () => {
    const h = dibujar(true);
    expect(h).toMatch(/lucide-save[^]*Guardar ahora/);
    expect(h).toMatch(/lucide-plus[^]*Agregar consigna/);
  });

  it("sin permiso no dibuja «Guardar ahora»", () => {
    expect(dibujar(false)).not.toContain("Guardar ahora");
  });

  it("el archivo no usa clases ni colores viejos", () => {
    expect(readFileSync(new URL("./editor-clase.tsx", import.meta.url), "utf8")).not.toMatch(VIEJO);
  });
});
