import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { distribuirTexto, lineasDeLaEtiqueta, pdfDeEtiquetas, limpio, renglonesDe, type EtiquetaDeSobre } from "./etiquetas";
import { textoDeContenido } from "./contenido";
import { urlDelSobre } from "./presentacion";

type Comun = Extract<EtiquetaDeSobre, { tipo: "COMUN" }>;
type Escolar = Extract<EtiquetaDeSobre, { tipo: "ESCOLAR" }>;

const comun = (n: number, extra: Partial<Comun> = {}): Comun => ({
  tipo: "COMUN", fotografo: "Ana Foto", cliente: "María Pérez", album: "Egresados", pedido: 100 + n, contenido: "2× 10x15",
  lote: "Lote 3", retiraCliente: false, qrUrl: `https://x.test${urlDelSobre(`p${n}.abc`)}`, ...extra,
});
const escolar = (extra: Partial<Escolar> = {}): Escolar => ({
  tipo: "ESCOLAR", alumno: "Ana Pérez", cliente: "Laura Gómez", curso: "5° A", escuela: "Escuela 123",
  contenido: textoDeContenido([
    { tipo: "IMPRESA", medida: "13x18", cantidad: 2 }, { tipo: "IMPRESA", medida: "15x21", cantidad: 1 }, { tipo: "DIGITAL", medida: null, cantidad: 3 },
  ]),
  pedido: 45, qrUrl: "https://x.test/q/abc", ...extra,
});
const paginas = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPageCount();

describe("lineasDeLaEtiqueta · escolar", () => {
  it("alumno, quién compró, curso, escuela, contenido y pedido", () => {
    assert.deepEqual(lineasDeLaEtiqueta(escolar()), [
      "Ana Pérez", "Compró: Laura Gómez", "5° A", "Escuela 123", "2× 13x18 · 1× 15x21 · 3 digitales", "Pedido #45",
    ]);
  });
  it("sin curso, escuela, contenido ni pedido, esas líneas no van", () => {
    assert.deepEqual(lineasDeLaEtiqueta(escolar({ curso: null, escuela: " ", contenido: "", pedido: null })), ["Ana Pérez", "Compró: Laura Gómez"]);
  });
});

describe("lineasDeLaEtiqueta · común", () => {
  it("la primera línea es «<Fotógrafo> + <Cliente>»", () => {
    assert.equal(lineasDeLaEtiqueta(comun(1))[0], "Ana Foto + María Pérez");
  });
  it("si retira el cliente, avisa que está pagado y nombra el laboratorio", () => {
    const l = lineasDeLaEtiqueta(comun(1, { retiraCliente: true, laboratorio: "Lab Centro" }));
    assert.ok(l.includes("RETIRA EL CLIENTE"));
    assert.ok(l.includes("PAGADO — no cobrar"));
    assert.ok(l.includes("Lab Centro"));
  });
  it("si no retira el cliente, no lleva la marca; trae pedido, lote, álbum y contenido", () => {
    const l = lineasDeLaEtiqueta(comun(1));
    assert.ok(!l.some((x) => x.includes("RETIRA EL CLIENTE")));
    assert.deepEqual(l.slice(1), ["Pedido #101 · Lote 3", "Egresados", "2× 10x15"]);
  });
});

describe("privacidad", () => {
  it("nunca imprime un correo ni un teléfono que venga en el nombre", () => {
    const todas = [
      ...lineasDeLaEtiqueta(escolar({ cliente: "laura@correo.com" })),
      ...lineasDeLaEtiqueta(escolar({ cliente: "+54 9 341 555-1234" })),
      ...lineasDeLaEtiqueta(comun(1, { cliente: "laura@correo.com" })),
      ...lineasDeLaEtiqueta(comun(2, { cliente: "341 555 1234" })),
    ];
    assert.ok(todas.every((l) => !l.includes("@") && !/\d{3}[\s-]?\d{3}/.test(l)), todas.join(" | "));
  });
});

describe("pdfDeEtiquetas", () => {
  it("24 etiquetas entran en una hoja y 25 piden dos (mezclando escolares y comunes)", async () => {
    const mix = (n: number) => Array.from({ length: n }, (_, i): EtiquetaDeSobre => (i % 2 ? escolar() : comun(i)));
    assert.equal(await paginas(await pdfDeEtiquetas(mix(24))), 1);
    assert.equal(await paginas(await pdfDeEtiquetas(mix(25))), 2);
  });
  it("la marca, la escuela larga y el contenido largo entran sin cortarse con «...»", async () => {
    const largo = escolar({
      escuela: "Escuela N° 123 Domingo Faustino Sarmiento de la Ciudad de Rosario",
      contenido: "2× 13x18 · 1× 15x21 · 4× 20x30 · 1 librito · 3 digitales",
    });
    const b0 = await PDFDocument.create();
    const b = await pdfDeEtiquetas([largo, comun(1, { retiraCliente: true, laboratorio: "Laboratorio Fotográfico Centro" })]);
    assert.equal(await paginas(b), 1);
    const font = await b0.embedFont(StandardFonts.Helvetica);
    const bold = await b0.embedFont(StandardFonts.HelveticaBold);
    const renglones = renglonesDe(lineasDeLaEtiqueta(largo).slice(1).concat(lineasDeLaEtiqueta(comun(1, { retiraCliente: true })).slice(1, 3)).map(limpio), font, bold, 8.5, 103);
    assert.ok(renglones.every((r) => !r.texto.endsWith("...")), renglones.map((r) => r.texto).join(" | "));
    assert.ok(renglones.some((r) => r.texto === "PAGADO — no cobrar"));
  });
  it("una etiqueta escolar sin QR no rompe el PDF", async () => {
    assert.equal(await paginas(await pdfDeEtiquetas([escolar({ qrUrl: null })])), 1);
  });
  it("textos con emojis y letras raras no rompen el PDF", async () => {
    const b = await pdfDeEtiquetas([comun(1, { cliente: "Peña 😀", retiraCliente: true, laboratorio: "Lab ñandú" }), escolar({ alumno: "Dvořák Łucja" })]);
    assert.equal(await paginas(b), 1);
    assert.equal(limpio("Dvořák Łucja"), "Dvorák Lucja");
  });
});

describe("caso extremo: todo largo a la vez", () => {
  const extremo = escolar({
    alumno: "Fernández de la Vega Rodríguez María Alejandra",
    cliente: "Laura Beatriz Gómez de Fernández",
    curso: "5° A Turno Mañana",
    escuela: "Escuela N° 123 Domingo Faustino Sarmiento de la Ciudad de Rosario Provincia de Santa Fe",
    contenido: "2× 13x18 · 1× 15x21 · 4× 20x30 · 3× 10x15 · 5× 30x45 · 1 librito · 12 digitales",
    pedido: 98765,
  });
  const ANCHO = (595 - 40) / 3;
  const ALTO = (842 - 40) / 8;
  const TEXTO_MAX = 103;

  it("nada se dibuja fuera de la celda y «Pedido #N» siempre aparece", async () => {
    const b0 = await PDFDocument.create();
    const font = await b0.embedFont(StandardFonts.Helvetica);
    const bold = await b0.embedFont(StandardFonts.HelveticaBold);
    const lineas = lineasDeLaEtiqueta(extremo).map(limpio).slice(1);
    const d = distribuirTexto(lineas, font, bold, TEXTO_MAX, ALTO);
    const ultimo = d.primero + (d.renglones.length - 1) * d.paso;
    assert.ok(ultimo <= ALTO - 8, `el último renglón queda a ${ultimo} de ${ALTO}`);
    assert.ok(d.renglones.some((r) => r.texto === "Pedido #98765"));
    for (const r of d.renglones) {
      assert.ok(r.size >= 6);
      assert.ok((r.negrita ? bold : font).widthOfTextAtSize(r.texto, r.size) <= TEXTO_MAX + 0.01, r.texto);
    }
    assert.equal(ANCHO > 0, true);
  });
  it("el PDF con el caso extremo sale en una hoja", async () => {
    assert.equal(await paginas(await pdfDeEtiquetas([extremo, comun(1, { retiraCliente: true, laboratorio: "Laboratorio Fotográfico Centro Rosario", album: "Egresados 2026 Promoción Especial de Gala", contenido: extremo.contenido })])), 1);
  });
  it("las etiquetas normales no cambian de tamaño: entran a 8.5 pt", async () => {
    const b0 = await PDFDocument.create();
    const font = await b0.embedFont(StandardFonts.Helvetica);
    const bold = await b0.embedFont(StandardFonts.HelveticaBold);
    const d = distribuirTexto(lineasDeLaEtiqueta(comun(1)).slice(1), font, bold, TEXTO_MAX, ALTO);
    assert.equal(d.paso, 11);
  });
});
