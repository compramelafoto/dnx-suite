import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  COOKIE_EQUIPO,
  DURACION_VINCULO_DIAS,
  MAX_CELULARES,
  VIDA_CODIGO_MIN,
  nombreDelCelular,
  notaDelEquipo,
  tipoDeQrEscaneado,
  tocaActualizarUso,
  vinculoVigente,
} from "./reglas";

const ahora = new Date("2026-12-17T12:00:00Z");
const min = (m: number) => new Date(ahora.getTime() + m * 60_000);

describe("constantes", () => {
  it("valores acordados", () => {
    assert.equal(DURACION_VINCULO_DIAS, 180);
    assert.equal(VIDA_CODIGO_MIN, 10);
    assert.equal(MAX_CELULARES, 10);
    assert.equal(COOKIE_EQUIPO, "equipo_cel");
  });
});

describe("nombreDelCelular", () => {
  it("recorta, rechaza vacío, no texto y más de 40", () => {
    assert.equal(nombreDelCelular("  Sabina "), "Sabina");
    assert.equal(nombreDelCelular(""), null);
    assert.equal(nombreDelCelular("   "), null);
    assert.equal(nombreDelCelular(42), null);
    assert.equal(nombreDelCelular(null), null);
    assert.equal(nombreDelCelular("a".repeat(41)), null);
    assert.equal(nombreDelCelular("a".repeat(40)), "a".repeat(40));
  });
});

describe("vinculoVigente", () => {
  const ok = { bajaAt: null, venceAt: min(60), tokenHash: "h" };
  it("vigente", () => assert.equal(vinculoVigente(ok, ahora), true));
  it("sin vencimiento sigue vigente", () => assert.equal(vinculoVigente({ ...ok, venceAt: null }, ahora), true));
  it("dado de baja", () => assert.equal(vinculoVigente({ ...ok, bajaAt: min(-5) }, ahora), false));
  it("vencido", () => assert.equal(vinculoVigente({ ...ok, venceAt: min(-1) }, ahora), false));
  it("sin token", () => assert.equal(vinculoVigente({ ...ok, tokenHash: null }, ahora), false));
});

describe("tocaActualizarUso", () => {
  it("nunca usado, 59 min, 61 min", () => {
    assert.equal(tocaActualizarUso(null, ahora), true);
    assert.equal(tocaActualizarUso(min(-59), ahora), false);
    assert.equal(tocaActualizarUso(min(-61), ahora), true);
  });
});

describe("notaDelEquipo", () => {
  it("arma la nota", () => {
    assert.equal(notaDelEquipo("Sabina"), "Listo para retirar (celular del equipo: Sabina)");
  });
});

describe("tipoDeQrEscaneado", () => {
  it("sobre", () => {
    assert.deepEqual(tipoDeQrEscaneado("https://www.compramelafoto.com/q/abc"), { tipo: "SOBRE", codigo: "abc" });
    assert.deepEqual(tipoDeQrEscaneado("https://compramelafoto.com/q/abc?x=1"), { tipo: "SOBRE", codigo: "abc" });
  });
  it("vínculo", () => {
    assert.deepEqual(tipoDeQrEscaneado("https://www.compramelafoto.com/equipo/vincular/XYZ"), { tipo: "VINCULO", codigo: "XYZ" });
  });
  it("rutas viejas de entrega son sobres", () => {
    assert.deepEqual(tipoDeQrEscaneado("https://compramelafoto.com/escolar/entrega/tok1"), { tipo: "SOBRE", codigo: "tok1" });
    assert.deepEqual(tipoDeQrEscaneado("https://compramelafoto.com/pedido/entrega/c2"), { tipo: "SOBRE", codigo: "c2" });
  });
  it("ruta relativa y mismo origen", () => {
    assert.deepEqual(tipoDeQrEscaneado("/q/abc"), { tipo: "SOBRE", codigo: "abc" });
    assert.deepEqual(tipoDeQrEscaneado("/equipo/vincular/XYZ"), { tipo: "VINCULO", codigo: "XYZ" });
    assert.deepEqual(tipoDeQrEscaneado("http://localhost:3000/q/abc", "http://localhost:3000"), { tipo: "SOBRE", codigo: "abc" });
    assert.deepEqual(tipoDeQrEscaneado("http://localhost:3000/q/abc"), { tipo: "OTRO" });
  });
  it("decodifica el código y rechaza vacío", () => {
    assert.deepEqual(tipoDeQrEscaneado("/q/a%20b"), { tipo: "SOBRE", codigo: "a b" });
    assert.deepEqual(tipoDeQrEscaneado("/q/"), { tipo: "OTRO" });
    assert.deepEqual(tipoDeQrEscaneado("/q/%E0%A4%A"), { tipo: "OTRO" });
  });
  it("otros", () => {
    assert.deepEqual(tipoDeQrEscaneado("https://otro.com/q/abc"), { tipo: "OTRO" });
    assert.deepEqual(tipoDeQrEscaneado("hola"), { tipo: "OTRO" });
    assert.deepEqual(tipoDeQrEscaneado(""), { tipo: "OTRO" });
    assert.deepEqual(tipoDeQrEscaneado("https://compramelafoto.com/q/a/b"), { tipo: "OTRO" });
  });
});
