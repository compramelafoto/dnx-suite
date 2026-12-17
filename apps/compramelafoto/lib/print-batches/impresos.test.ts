import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";

import { limpio, pdfEtiquetaDeLote, pdfEtiquetasDeLotes, pdfRemito, textoDeContenido } from "./impresos";

const paginas = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPageCount();

describe("textoDeContenido", () => {
  it("agrupa medida y acabado, omite el acabado vacío y ordena por medida", () => {
    assert.equal(
      textoDeContenido([
        { medida: "13x18", acabado: "brillo", cantidad: 1 },
        { medida: "10x15", acabado: "", cantidad: 2 },
        { medida: "13x18", acabado: "brillo", cantidad: 2 },
      ]),
      "2× 10x15 · 3× 13x18 brillo",
    );
  });
});

describe("pdfEtiquetaDeLote y pdfRemito", () => {
  it("la etiqueta es de una hoja", async () => {
    const b = await pdfEtiquetaDeLote({ lote: "Lote 3", fotografo: "Ana", laboratorio: "Lab", pedidos: 2, copias: 5, qrUrl: "https://x.test/a" });
    assert.equal(await paginas(b), 1);
  });
  it("el remito pasa a una segunda hoja cuando las filas no entran", async () => {
    const fila = (i: number) => ({ pedido: i, nombre: "Ana + Cliente", contenido: "2× 10x15", retiraCliente: i % 2 === 0 });
    const uno = await pdfRemito({ lote: "Lote 3", fotografo: "Ana", laboratorio: "Lab", filas: Array.from({ length: 10 }, (_, i) => fila(i)) });
    const dos = await pdfRemito({ lote: "Lote 3", fotografo: "Ana", laboratorio: "Lab", filas: Array.from({ length: 50 }, (_, i) => fila(i)), noIncluidos: ["Pedido 9: sin fotos"] });
    assert.equal(await paginas(uno), 1);
    assert.equal(await paginas(dos), 2);
  });
});

describe("pdfEtiquetasDeLotes", () => {
  const lote = (i: number) => ({ lote: `Lote ${i}`, fotografo: "Ana", laboratorio: "Lab", pedidos: 2, copias: 5, qrUrl: `https://x.test/${i}` });
  it("pone cuatro etiquetas por hoja A4 apaisada", async () => {
    const cuatro = await PDFDocument.load(await pdfEtiquetasDeLotes([1, 2, 3, 4].map(lote)));
    assert.equal(cuatro.getPageCount(), 1);
    const { width, height } = cuatro.getPage(0).getSize();
    assert.deepEqual([Math.round(width), Math.round(height)], [842, 595]);
    assert.equal(await paginas(await pdfEtiquetasDeLotes([1, 2, 3, 4, 5].map(lote))), 2);
  });
});

describe("limpio", () => {
  it("conserva tildes, ñ, «×» y «·», y saca los emojis", () => {
    assert.equal(limpio("Peña José"), "Peña José");
    const c = textoDeContenido([{ medida: "13x18", acabado: "brillo", cantidad: 3 }, { medida: "10x15", acabado: "", cantidad: 2 }]);
    assert.equal(limpio(c), c);
    assert.equal(limpio("Ana 😀 Foto"), "Ana  Foto");
    assert.equal(limpio("Dvořák Łucja Čech"), "Dvorák Lucja Cech");
  });
});
