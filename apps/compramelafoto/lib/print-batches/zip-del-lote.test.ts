import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { PDF_DE_CONTROL, PEDIDOS_POR_PARTE, entroEnLaParte, nombreDeLaParte, partesDelLote, pdfsDeLaParte } from "./partes-del-lote";

const ids = (n: number) => Array.from({ length: n }, (_, i) => 1000 + i);

describe("partesDelLote", () => {
  it("de a 15 pedidos por parte", () => {
    assert.equal(PEDIDOS_POR_PARTE, 15);
  });

  it("sin pedidos no hay partes", () => {
    assert.deepEqual(partesDelLote([]), []);
  });

  it("15 pedidos entran en una sola parte", () => {
    assert.deepEqual(partesDelLote(ids(15)), [ids(15)]);
  });

  it("16 pedidos van en dos partes: 15 y 1", () => {
    const partes = partesDelLote(ids(16));
    assert.deepEqual(partes.map((p) => p.length), [15, 1]);
    assert.deepEqual(partes[1], [1015]);
  });

  it("respeta el orden en que vienen", () => {
    const desordenados = [9, 3, 7, ...ids(14), 1];
    assert.deepEqual(partesDelLote(desordenados).flat(), desordenados);
  });
});

describe("nombreDeLaParte", () => {
  it("«<Lote> - parte <k> de <n>.zip»", () => {
    assert.equal(nombreDeLaParte("Lote 4", 2, 3), "Lote 4 - parte 2 de 3.zip");
  });
});

describe("pdfsDeLaParte", () => {
  it("la primera parte lleva remito, sobres y la etiqueta del lote", () => {
    assert.deepEqual(pdfsDeLaParte(1), ["remito", "sobres", "etiqueta"]);
  });

  it("las demás partes llevan remito y sobres, sin repetir la etiqueta", () => {
    assert.deepEqual(pdfsDeLaParte(2), ["remito", "sobres"]);
    assert.deepEqual(pdfsDeLaParte(5), ["remito", "sobres"]);
  });

  it("los nombres de los archivos de control", () => {
    assert.deepEqual(PDF_DE_CONTROL, { remito: "REMITO.pdf", sobres: "SOBRES.pdf", etiqueta: "ETIQUETA DEL LOTE.pdf" });
  });
});

describe("entroEnLaParte", () => {
  const parte = new Set(["1001", "1002"]);

  it("sin parte entran todos los pedidos", () => {
    assert.equal(entroEnLaParte(1005, null), true);
    assert.equal(entroEnLaParte(null, null), true);
  });

  it("con parte, sólo los pedidos que están en sus planes", () => {
    assert.equal(entroEnLaParte(1001, parte), true);
    assert.equal(entroEnLaParte(1005, parte), false);
  });

  it("una fila sin pedido de álbum no entra en una parte", () => {
    assert.equal(entroEnLaParte(null, parte), false);
  });
});
