import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buscarEnTodo, textosDe } from "./buscar-en-todo";

const pedido = {
  id: 7096,
  buyerName: "María Encarnación Alonso",
  buyerEmail: "familia@ejemplo.com",
  buyerPhone: "+54 9 3454-073061",
  studentFirstName: "Callaci Lázaro",
  schoolCourse: { name: "Sala 3B" },
  album: { title: "San Patricio 2026", school: { name: "Colegio San Patricio" } },
  copias: { printBatchName: "Lote 7 · 03/12" },
  createdAt: "2026-11-26T22:12:41.623Z",
  disenos: [{ id: 230, status: "EXPORTED" }],
};

describe("buscador de los paneles", () => {
  it("sin palabras coincide todo", () => {
    assert.ok(buscarEnTodo(pedido, ""));
    assert.ok(buscarEnTodo(pedido, "   "));
  });

  it("encuentra nombre, correo, curso, colegio y lote, sin acentos ni mayúsculas", () => {
    for (const q of ["lazaro", "CALLACI", "encarnacion alonso", "familia@ejemplo", "sala 3b", "patricio", "lote 7"]) {
      assert.ok(buscarEnTodo(pedido, q), q);
    }
  });

  it("todas las palabras tienen que estar", () => {
    assert.ok(buscarEnTodo(pedido, "callaci 3b"));
    assert.ok(!buscarEnTodo(pedido, "callaci 4a"));
  });

  it("encuentra el número de pedido y el teléfono escrito de otra forma", () => {
    assert.ok(buscarEnTodo(pedido, "#7096"));
    assert.ok(buscarEnTodo(pedido, "3454073061"));
    assert.ok(buscarEnTodo(pedido, "3454-073061"));
    assert.ok(buscarEnTodo(pedido, "230"));
    assert.ok(!buscarEnTodo(pedido, "9999"));
  });

  it("encuentra la fecha como se lee en pantalla", () => {
    assert.ok(buscarEnTodo(pedido, "26/11"));
    assert.ok(buscarEnTodo(pedido, "26/11/2026"));
  });

  it("no se cuelga con datos circulares ni muy hondos", () => {
    const a: Record<string, unknown> = { nombre: "x" };
    a.yo = a;
    assert.ok(textosDe(a).includes("x"));
  });
});
