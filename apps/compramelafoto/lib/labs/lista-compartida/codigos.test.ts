import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { asignarCodigos, type RenglonAnterior, type RenglonEntrante } from "./codigos";

function nuevo(clave: string, producto = "Foto", medida: string | null = "10x15"): RenglonEntrante {
  return {
    fila: 1, tipo: "impresion", categoria: "fotos", producto, modelo: null, medida, variante: null,
    cantidadMinima: null, unidad: "u", costoMinor: 100, codigoProveedor: null, notas: null, clave,
  };
}
function anterior(codigo: string, clave: string, producto = "Foto", medida: string | null = "10x15"): RenglonAnterior {
  return { codigo, clave, producto, medida };
}
function contador() {
  let n = 0;
  return () => `N${++n}`;
}

describe("asignarCodigos", () => {
  it("misma clave hereda el código", () => {
    const r = asignarCodigos([anterior("A1", "k1")], [nuevo("k1")], {}, contador());
    assert.equal(r.renglones[0].codigo, "A1");
    assert.equal(r.paresPosibles.length, 0);
  });

  it("unión manual hereda el código", () => {
    const r = asignarCodigos([anterior("A1", "viejo")], [nuevo("nuevo")], { nuevo: "A1" }, contador());
    assert.equal(r.renglones[0].codigo, "A1");
    assert.equal(r.paresPosibles.length, 0);
  });

  it("unión vacía → código nuevo y sin par", () => {
    const r = asignarCodigos([anterior("A1", "viejo")], [nuevo("nuevo")], { nuevo: "" }, contador());
    assert.equal(r.renglones[0].codigo, "N1");
    assert.equal(r.paresPosibles.length, 0);
  });

  it("unión a un código inexistente o ya tomado se ignora", () => {
    const r = asignarCodigos(
      [anterior("A1", "k1")],
      [nuevo("k1"), nuevo("otro", "Otra"), nuevo("x", "X")],
      { otro: "A1", x: "ZZZ" },
      contador(),
    );
    assert.equal(r.renglones[0].codigo, "A1");
    assert.equal(r.renglones[1].codigo, "N1");
    assert.equal(r.renglones[2].codigo, "N2");
  });

  it("sin unir con anteriores sueltos de la misma medida → par posible", () => {
    const r = asignarCodigos(
      [anterior("A1", "viejo", "Foto vieja", "15 X 10"), anterior("A2", "otro", "Otra", "20x30")],
      [nuevo("nuevo", "Foto nueva", "10x15")],
      {},
      contador(),
    );
    assert.equal(r.renglones[0].codigo, "N1");
    assert.equal(r.paresPosibles.length, 1);
    assert.equal(r.paresPosibles[0].clave, "nuevo");
    assert.deepEqual(r.paresPosibles[0].candidatos.map((c) => c.codigo), ["A1"]);
  });

  it("primera lista: todos códigos nuevos y ningún par", () => {
    const r = asignarCodigos([], [nuevo("a"), nuevo("b")], {}, contador());
    assert.deepEqual(r.renglones.map((x) => x.codigo), ["N1", "N2"]);
    assert.equal(r.paresPosibles.length, 0);
    assert.equal(r.cayo, false);
  });

  it("79 de 100 → cayo true; 80 de 100 → cayo false", () => {
    const ant = Array.from({ length: 100 }, (_, i) => anterior(`A${i}`, `k${i}`));
    const mk = (n: number) => Array.from({ length: n }, (_, i) => nuevo(`k${i}`));
    assert.equal(asignarCodigos(ant, mk(79), {}, contador()).cayo, true);
    assert.equal(asignarCodigos(ant, mk(80), {}, contador()).cayo, false);
  });
});
