import assert from "node:assert/strict";
import test from "node:test";

import {
  agruparPorConcurso,
  anotacionPorTelefono,
  laAnotacionEsDe,
  lecturasDeTelefono,
} from "./invitacionAnticipada";

test("el mismo celular escrito de distintas formas da los mismos diez dígitos", () => {
  for (const t of ["+54 9 341 571-3600", "5493415713600", "3415713600", "0341 15 571 3600", "341 15 5713600"]) {
    assert.ok(lecturasDeTelefono(t).includes("3415713600"), t);
  }
});

test("sin teléfono no hay lectura", () => {
  assert.deepEqual(lecturasDeTelefono(null), []);
  assert.deepEqual(lecturasDeTelefono("123"), []);
});

test("la anotación por teléfono reconoce a quien cargó ese número en la ficha", () => {
  const a = anotacionPorTelefono("+54 9 341 571-3600");
  assert.equal(a, "tel:3415713600");
  assert.ok(laAnotacionEsDe(a, { email: "cualquiera@x.com", telefono: "0341 155713600" }));
  assert.ok(!laAnotacionEsDe(a, { email: "cualquiera@x.com", telefono: "3415713601" }));
  assert.ok(!laAnotacionEsDe(a, { email: "cualquiera@x.com", telefono: null }));
});

test("la anotación por correo no distingue mayúsculas y no mira el teléfono", () => {
  assert.ok(laAnotacionEsDe("Roleotta167@gmail.com", { email: "roleotta167@gmail.com", telefono: null }));
  assert.ok(!laAnotacionEsDe("otro@gmail.com", { email: "roleotta167@gmail.com", telefono: "3415713600" }));
});

test("dos categorías del mismo concurso salen en una sola invitación", () => {
  const g = agruparPorConcurso([
    { id: "a", organizationId: "o", contestId: "c", categoryId: "aerea", sentByUserId: 3 },
    { id: "b", organizationId: "o", contestId: "c", categoryId: "prof", sentByUserId: 3 },
    { id: "z", organizationId: "o", contestId: "c", categoryId: "prof", sentByUserId: 3 },
  ]);
  assert.equal(g.length, 1);
  assert.deepEqual(g[0]?.categoryIds, ["aerea", "prof"]);
  assert.deepEqual(g[0]?.filaIds, ["a", "b", "z"]);
});
