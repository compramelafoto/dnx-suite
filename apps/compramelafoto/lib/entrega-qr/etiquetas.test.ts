import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { lineasDeLaEtiqueta, pdfDeEtiquetas, limpio, renglonesDe, type EtiquetaDeSobre } from "./etiquetas";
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
