import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { textoDeContenido } from "./contenido";

describe("textoDeContenido", () => {
  it("junta impresas por medida, ordenadas", () => {
    assert.equal(
      textoDeContenido([
        { tipo: "IMPRESA", medida: "13x18", cantidad: 2 },
        { tipo: "IMPRESA", medida: "15x21", cantidad: 1 },
      ]),
      "2× 13x18 · 1× 15x21",
    );
  });

  it("ordena por medida y suma las repetidas", () => {
    assert.equal(
      textoDeContenido([
        { tipo: "IMPRESA", medida: "15x21", cantidad: 1 },
        { tipo: "IMPRESA", medida: "13x18", cantidad: 1 },
        { tipo: "IMPRESA", medida: "15x21", cantidad: 2 },
      ]),
      "1× 13x18 · 3× 15x21",
    );
  });

  it("los digitales no van en el sobre: no se nombran", () => {
    assert.equal(
      textoDeContenido([
        { tipo: "IMPRESA", medida: "13x18", cantidad: 2 },
        { tipo: "DIGITAL", medida: null, cantidad: 3 },
      ]),
      "2× 13x18",
    );
    assert.equal(textoDeContenido([{ tipo: "DIGITAL", medida: null, cantidad: 1 }]), "");
  });

  it("una impresa sin medida se llama «Sin medida»", () => {
    assert.equal(textoDeContenido([{ tipo: "IMPRESA", medida: null, cantidad: 2 }]), "2× Sin medida");
  });

  it("sin nada devuelve vacío", () => {
    assert.equal(textoDeContenido([]), "");
  });

  it("ignora cantidades que no son positivas", () => {
    assert.equal(textoDeContenido([{ tipo: "IMPRESA", medida: "10x15", cantidad: 0 }]), "");
  });

  it("el librito de la tienda va como «1 librito»", () => {
    assert.equal(textoDeContenido([], 1), "1 librito");
  });

  it("libritos en plural, después de las copias", () => {
    assert.equal(textoDeContenido([{ tipo: "IMPRESA", medida: "13x18", cantidad: 2 }], 2), "2× 13x18 · 2 libritos");
  });

  it("un librito de 2 fotos es 1 librito (pedidos 7028, 7080, 7410 y 6821 de San Patricio)", () => {
    // El canje guarda un ítem «Librito» y un digital por cada foto elegida.
    const canje = [
      { tipo: "DIGITAL" as const, medida: null, cantidad: 1 },
      { tipo: "IMPRESA" as const, medida: "Librito", cantidad: 1 },
      { tipo: "DIGITAL" as const, medida: null, cantidad: 1 },
      { tipo: "IMPRESA" as const, medida: "Librito", cantidad: 1 },
    ];
    assert.equal(textoDeContenido(canje, 1), "1 librito");
    assert.equal(textoDeContenido([...canje, { tipo: "IMPRESA", medida: "15x21 cm", cantidad: 1 }], 1), "1× 15x21 cm · 1 librito");
  });

  it("los libritos los cuenta el diseño, no los ítems", () => {
    assert.equal(textoDeContenido([{ tipo: "IMPRESA", medida: " librito ", cantidad: 1 }], 2), "2 libritos");
  });

  it("sin diseño todavía, los ítems «Librito» se dicen «1 librito», nunca como medida", () => {
    assert.equal(textoDeContenido([{ tipo: "IMPRESA", medida: "Librito", cantidad: 2 }]), "1 librito");
  });

  it("un pedido sin ítem «Librito» pero con diseño sigue diciendo «1 librito»", () => {
    assert.equal(textoDeContenido([{ tipo: "IMPRESA", medida: "13x18", cantidad: 1 }], 1), "1× 13x18 · 1 librito");
  });
});
