import assert from "node:assert/strict";
import { test } from "node:test";
import { alternarCurso, comoListaDeCursos, nombrarCursos, ordenarCursos, pasaElFiltroDeCursos } from "./filtro-de-cursos";

test("lee el curso único que guardaba la versión anterior", () => {
  assert.deepEqual(comoListaDeCursos("2° Grado A"), ["2° Grado A"]);
  assert.deepEqual(comoListaDeCursos(""), []);
});

test("lee la lista guardada, sin repetidos ni basura", () => {
  assert.deepEqual(comoListaDeCursos(["2° A", "2° A", "", 7, null, "3° B"]), ["2° A", "3° B"]);
  assert.equal(comoListaDeCursos({ curso: "2° A" }), null);
  assert.equal(comoListaDeCursos(null), null);
});

test("tocar un curso lo suma y volver a tocarlo lo saca", () => {
  const uno = alternarCurso([], "2° A");
  const dos = alternarCurso(uno, "3° B");
  assert.deepEqual(dos, ["2° A", "3° B"]);
  assert.deepEqual(alternarCurso(dos, "2° A"), ["3° B"]);
});

test("sin cursos elegidos se ven todos, también los pedidos sin curso", () => {
  assert.equal(pasaElFiltroDeCursos([], "2° A"), true);
  assert.equal(pasaElFiltroDeCursos([], null), true);
});

test("con varios cursos se ven los de cualquiera de ellos y ninguno más", () => {
  const elegidos = ["2° A", "3° B"];
  assert.equal(pasaElFiltroDeCursos(elegidos, "2° A"), true);
  assert.equal(pasaElFiltroDeCursos(elegidos, "3° B"), true);
  assert.equal(pasaElFiltroDeCursos(elegidos, "4° A"), false);
  assert.equal(pasaElFiltroDeCursos(elegidos, null), false);
});

test("ordena los cursos por número y no repite", () => {
  assert.deepEqual(ordenarCursos(["10° A", "2° B", "2° A", "2° B"]), ["2° A", "2° B", "10° A"]);
});

test("nombra los cursos y resume cuando son muchos", () => {
  assert.equal(nombrarCursos([]), "");
  assert.equal(nombrarCursos(["3° B", "2° A"]), "2° A, 3° B");
  assert.equal(nombrarCursos(["1° A", "2° A", "3° A", "4° A", "5° A"], 3), "1° A, 2° A, 3° A y 2 más");
});
