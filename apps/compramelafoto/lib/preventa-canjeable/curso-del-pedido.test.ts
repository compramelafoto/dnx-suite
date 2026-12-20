import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  cursoDelPedido,
  normalizarCursoEscrito,
  resolverCursoEscolar,
  textoCursoDelPedido,
} from "./curso-del-pedido";

test("cursoDelPedido: usa el curso de la lista de la escuela cuando existe", () => {
  assert.deepEqual(
    cursoDelPedido({ schoolCourse: { name: "7mo", division: "A" }, studentCourseSnapshot: "otro" }),
    { name: "7mo", division: "A" },
  );
});

test("cursoDelPedido: usa el curso escrito a mano cuando no hay curso de la lista", () => {
  assert.deepEqual(cursoDelPedido({ schoolCourse: null, studentCourseSnapshot: " 6to B " }), {
    name: "6to B",
    division: null,
  });
});

test("cursoDelPedido: null si no hay ninguno", () => {
  assert.equal(cursoDelPedido({ schoolCourse: null, studentCourseSnapshot: "  " }), null);
  assert.equal(textoCursoDelPedido({}), null);
});

test("textoCursoDelPedido: arma el texto con la división", () => {
  assert.equal(textoCursoDelPedido({ schoolCourse: { name: "7mo", division: "A" } }), "7mo A");
});

test("normalizarCursoEscrito: limpia espacios, corta textos largos y rechaza vacíos", () => {
  assert.equal(normalizarCursoEscrito("  7mo    A "), "7mo A");
  assert.equal(normalizarCursoEscrito("x".repeat(100))?.length, 60);
  assert.equal(normalizarCursoEscrito("   "), null);
  assert.equal(normalizarCursoEscrito(7), null);
  assert.equal(normalizarCursoEscrito(undefined), null);
});

test("resolverCursoEscolar: escuela sin cursos acepta el curso escrito", () => {
  assert.deepEqual(resolverCursoEscolar({ cursosDeLaEscuela: [], schoolCourseId: null, cursoEscrito: "7mo A" }), {
    ok: true,
    schoolCourseId: null,
    cursoTexto: "7mo A",
  });
});

test("resolverCursoEscolar: escuela sin cursos pide escribirlo si falta", () => {
  assert.deepEqual(resolverCursoEscolar({ cursosDeLaEscuela: [], schoolCourseId: null, cursoEscrito: null }), {
    ok: false,
    error: "Escribí el curso/división del alumno",
  });
});

test("resolverCursoEscolar: escuela con cursos exige uno de la lista y descarta lo escrito", () => {
  const cursos = [{ id: 3 }, { id: 4 }];
  assert.deepEqual(resolverCursoEscolar({ cursosDeLaEscuela: cursos, schoolCourseId: 4, cursoEscrito: "x" }), {
    ok: true,
    schoolCourseId: 4,
    cursoTexto: null,
  });
  assert.equal(
    resolverCursoEscolar({ cursosDeLaEscuela: cursos, schoolCourseId: null, cursoEscrito: "7mo A" }).ok,
    false,
  );
  assert.deepEqual(resolverCursoEscolar({ cursosDeLaEscuela: cursos, schoolCourseId: 9, cursoEscrito: null }), {
    ok: false,
    error: "Curso no válido para esta escuela",
  });
});
