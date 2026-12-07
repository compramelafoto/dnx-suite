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
  it("recorta el secreto configurado igual que el recibido", () => {
    assert.equal(autorizadoSync("Bearer abc", "abc\n"), true);
    assert.equal(autorizadoSync("Bearer abc", "  abc  "), true);
    assert.equal(autorizadoSync("Bearer abc ", " abc"), true);
    assert.equal(autorizadoSync("Bearer ", "   "), false);
  });
});

describe("validarRenglonesEntrantes", () => {
  it("acepta renglones válidos", () => {
    const r = validarRenglonesEntrantes([renglon()]);
    assert.equal(r.ok, true);
  });
  it("acepta categoría vacía (la lista privada puede no tenerla)", () => {
    const r = validarRenglonesEntrantes([renglon({ categoria: "" })]);
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.renglones[0]!.categoria, "");
  });
  it("categoría que no es texto rechaza con un mensaje claro", () => {
    assert.deepEqual(validarRenglonesEntrantes([renglon({ categoria: null })]), { ok: false, error: "renglón 1: categoria inválida" });
    assert.equal(validarRenglonesEntrantes([renglon({ categoria: 5 })]).ok, false);
  });
  it("producto vacío sigue siendo obligatorio", () => {
    assert.deepEqual(validarRenglonesEntrantes([renglon({ producto: " " })]), { ok: false, error: "renglón 1: producto es obligatorio" });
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
