import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { esFormatoEscolar, formatoDelLote, resumenEscolar, trabajoDelResumen } from "./lote-escolar-reglas";
import { correoDeLoteEscolar } from "./correos";

describe("lotes escolares al laboratorio", () => {
  it("el resumen lleva alumno, curso y colegio, el trabajo y el formato, sin datos de contacto", () => {
    const r = resumenEscolar({ alumno: "Pérez Ana", curso: "Sala 4A", colegio: "Colegio X" }, "LIBRITO", "PDF");
    assert.deepEqual(r, { cliente: "Pérez Ana", album: "Sala 4A · Colegio X", trabajo: "Librito", formato: "PDF", copias: [] });
    assert.equal(resumenEscolar({ alumno: " ", curso: "", colegio: "" }, "COPIAS", "JPG").cliente, "Sin nombre");
    assert.equal(trabajoDelResumen(resumenEscolar({ alumno: "A", curso: "", colegio: "" }, "COPIAS", "JPG")), "Copias sueltas");
  });

  it("el formato del lote es el de sus filas, JPG si ninguna lo dice", () => {
    assert.equal(formatoDelLote([{ formato: "PDF" }, { formato: "PDF" }]), "PDF");
    assert.equal(formatoDelLote([{}, null, "x"]), "JPG");
    assert.equal(formatoDelLote([]), "JPG");
    assert.equal(esFormatoEscolar("jpg"), false);
  });

  it("el correo dice el formato, los trabajos y el enlace, y escapa el mensaje", () => {
    const c = correoDeLoteEscolar({
      nombreLote: "Lote 8 · 03/12",
      fotografo: "Ceci",
      libritos: 2,
      pedidosDeCopias: 1,
      formato: "JPG",
      mensaje: "<b>urgente</b>",
      enlace: "https://x.test/lab/lote/abc",
      labTieneCuenta: true,
      labEmail: "lab@x.test",
      baseUrl: "https://x.test",
    });
    assert.match(c.subject, /2 libritos y 1 pedido de copias, en JPG/);
    assert.match(c.body, /Formato: JPG/);
    assert.match(c.body, /https:\/\/x\.test\/lab\/lote\/abc/);
    assert.ok(!c.htmlBody.includes("<b>urgente</b>"));
    assert.ok(!c.body.includes("lab/registro"));
  });
});
