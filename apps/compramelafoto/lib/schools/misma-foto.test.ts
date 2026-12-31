import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { enTandas, fotoParaTodos, leerListaMismaFoto } from "./misma-foto";

describe("leerListaMismaFoto", () => {
  it("lee la lista guardada sin repetir packs", () => {
    assert.deepEqual(leerListaMismaFoto(JSON.stringify({ packs: [3, 4, 3, "x"], cursos: ["1 A"] })), {
      packs: [3, 4],
      cursos: ["1 A"],
    });
  });
  it("cualquier cosa rara es que no hay lista", () => {
    assert.equal(leerListaMismaFoto(null), null);
    assert.equal(leerListaMismaFoto("{"), null);
    assert.equal(leerListaMismaFoto(JSON.stringify({ packs: [] })), null);
  });
});

describe("fotoParaTodos", () => {
  it("manda la foto del lugar grupal", () => {
    assert.equal(fotoParaTodos(9, [4, 9]), 9);
  });
  it("sin lugar grupal: sólo si todos los lugares llevan la misma", () => {
    assert.equal(fotoParaTodos(null, [7, 7]), 7);
    assert.equal(fotoParaTodos(null, [7]), 7);
    assert.equal(fotoParaTodos(null, [7, 8]), null);
    assert.equal(fotoParaTodos(null, [7, null]), null);
    assert.equal(fotoParaTodos(null, []), null);
  });
});

describe("enTandas", () => {
  it("parte la lista de a N", () => {
    assert.deepEqual(enTandas([1, 2, 3, 4, 5, 6, 7], 5), [[1, 2, 3, 4, 5], [6, 7]]);
    assert.deepEqual(enTandas([], 5), []);
  });
});
