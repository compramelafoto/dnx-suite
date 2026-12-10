import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { textoDeContenido } from "./contenido";

describe("textoDeContenido", () => {
  it("junta impresas por medida, ordenadas, y al final los digitales", () => {
    assert.equal(
      textoDeContenido([
        { tipo: "IMPRESA", medida: "13x18", cantidad: 2 },
        { tipo: "IMPRESA", medida: "15x21", cantidad: 1 },
        { tipo: "DIGITAL", medida: null, cantidad: 3 },
      ]),
      "2× 13x18 · 1× 15x21 · 3 digitales",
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

  it("un digital va en singular", () => {
    assert.equal(textoDeContenido([{ tipo: "DIGITAL", medida: null, cantidad: 1 }]), "1 digital");
  });

  it("suma los digitales de varias líneas", () => {
    assert.equal(
      textoDeContenido([
        { tipo: "DIGITAL", medida: null, cantidad: 1 },
        { tipo: "DIGITAL", medida: null, cantidad: 1 },
      ]),
      "2 digitales",
    );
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

  it("libritos en plural y entre las copias y los digitales", () => {
    assert.equal(
      textoDeContenido(
        [
          { tipo: "IMPRESA", medida: "13x18", cantidad: 2 },
          { tipo: "DIGITAL", medida: null, cantidad: 4 },
        ],
        2,
      ),
      "2× 13x18 · 2 libritos · 4 digitales",
    );
  });

  it("el librito se cuenta una sola vez: el ítem «Librito» del canje no se suma a los diseños", () => {
    // Canje 6821: 2 ítems «Librito» de 1 y 1 diseño → 2 libritos (2 copias del mismo diseño).
    assert.equal(
      textoDeContenido(
        [
          { tipo: "IMPRESA", medida: "Librito", cantidad: 1 },
          { tipo: "IMPRESA", medida: "Librito", cantidad: 1 },
        ],
        1,
      ),
      "2 libritos",
    );
    // 1 diseño y 1 ítem → 1 librito.
    assert.equal(textoDeContenido([{ tipo: "IMPRESA", medida: " librito ", cantidad: 1 }], 1), "1 librito");
    // 2 diseños y 1 ítem → 2 libritos.
    assert.equal(textoDeContenido([{ tipo: "IMPRESA", medida: "Librito", cantidad: 1 }], 2), "2 libritos");
    assert.equal(
      textoDeContenido(
        [
          { tipo: "IMPRESA", medida: "Librito", cantidad: 1 },
          { tipo: "IMPRESA", medida: "13x18", cantidad: 2 },
          { tipo: "DIGITAL", medida: null, cantidad: 3 },
        ],
        1,
      ),
      "2× 13x18 · 1 librito · 3 digitales",
    );
  });

  it("sin diseños, el ítem «Librito» se dice como librito y no como medida", () => {
    assert.equal(textoDeContenido([{ tipo: "IMPRESA", medida: "Librito", cantidad: 2 }]), "2 libritos");
  });

  it("un pedido sin ítem «Librito» pero con diseño sigue diciendo «1 librito»", () => {
    assert.equal(textoDeContenido([{ tipo: "IMPRESA", medida: "13x18", cantidad: 1 }], 1), "1× 13x18 · 1 librito");
  });
});
