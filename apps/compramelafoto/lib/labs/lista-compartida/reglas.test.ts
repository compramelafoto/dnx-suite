import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { autorizadoSync, duenioDeLista, validarRenglonesEntrantes } from "./reglas";

function renglon(over: Record<string, unknown> = {}) {
  return {
    fila: 1, tipo: "PRODUCTO", categoria: "fotos", producto: "Foto", modelo: null, medida: "10x15",
    variante: null, cantidadMinima: null, unidad: "u", costoMinor: 100, codigoProveedor: null, notas: null,
    clave: "k1", ...over,
  };
}

describe("duenioDeLista", () => {
  it("aprobado con usuario → LAB", () => {
    assert.equal(duenioDeLista({ userId: 5, approvalStatus: "APPROVED" }), "LAB");
  });
  it("pendiente con usuario → PLATAFORMA", () => {
    assert.equal(duenioDeLista({ userId: 5, approvalStatus: "PENDING" }), "PLATAFORMA");
  });
  it("sin usuario → PLATAFORMA", () => {
    assert.equal(duenioDeLista({ userId: null, approvalStatus: "APPROVED" }), "PLATAFORMA");
  });
});

describe("autorizadoSync", () => {
  it("secreto vacío rechaza aunque el header coincida", () => {
    assert.equal(autorizadoSync("Bearer ", ""), false);
    assert.equal(autorizadoSync("Bearer ", undefined), false);
  });
  it("acepta el secreto correcto y rechaza el incorrecto", () => {
    assert.equal(autorizadoSync("Bearer abc", "abc"), true);
    assert.equal(autorizadoSync("Bearer abd", "abc"), false);
    assert.equal(autorizadoSync(null, "abc"), false);
  });
});

describe("validarRenglonesEntrantes", () => {
  it("acepta renglones válidos", () => {
    const r = validarRenglonesEntrantes([renglon()]);
    assert.equal(r.ok, true);
  });
  it("costo cero rechaza", () => {
    assert.equal(validarRenglonesEntrantes([renglon({ costoMinor: 0 })]).ok, false);
  });
  it("costo con decimales rechaza", () => {
    assert.equal(validarRenglonesEntrantes([renglon({ costoMinor: 10.5 })]).ok, false);
  });
  it("3001 renglones rechaza", () => {
    const muchos = Array.from({ length: 3001 }, (_, i) => renglon({ fila: i + 1, clave: `k${i}` }));
    assert.equal(validarRenglonesEntrantes(muchos).ok, false);
  });
  it("lista vacía o no-arreglo rechaza", () => {
    assert.equal(validarRenglonesEntrantes([]).ok, false);
    assert.equal(validarRenglonesEntrantes("x").ok, false);
  });
});
