import test from "node:test";
import assert from "node:assert/strict";
import { atenderLectura, pasoSiguiente } from "./entrega-rapida";

const base = { actor: "FOTOGRAFO", acciones: ["ENTREGADO"], paso: "EN_LABORATORIO", textoDelEstado: "En el laboratorio" } as const;
const vista = (c: object) => ({ ...base, acciones: [...base.acciones], ...c }) as Parameters<typeof pasoSiguiente>[0];

test("el fotógrafo entrega aunque el lote siga en el laboratorio", () => {
  assert.deepEqual(pasoSiguiente(vista({})), { hacer: "ENTREGAR" });
});

test("sin sesión pide entrar y no marca nada", () => {
  assert.deepEqual(pasoSiguiente(vista({ actor: "ANONIMO", acciones: [] })), { hacer: "INICIAR_SESION" });
});

test("un sobre ya entregado avisa y no se vuelve a marcar", () => {
  assert.equal(pasoSiguiente(vista({ paso: "ENTREGADO", acciones: [] })).hacer, "AVISAR");
  assert.deepEqual(pasoSiguiente(vista({ paso: "ENTREGADO" })), { hacer: "AVISAR", tono: "repetido", texto: "Ya estaba entregado." });
});

test("cancelado, sin imprimir o de otra cuenta: error, nunca se entrega", () => {
  for (const c of [{ paso: "CANCELADO" }, { acciones: ["LISTO"] }, { actor: "CLIENTE", acciones: ["RECIBIDO"] }, { actor: "EQUIPO", acciones: ["LISTO"] }]) {
    const p = pasoSiguiente(vista(c));
    assert.equal(p.hacer, "AVISAR");
    assert.equal(p.hacer === "AVISAR" && p.tono, "error");
  }
});

test("la misma etiqueta quieta frente a la cámara no se repite; otra sí se atiende", () => {
  const ultimo = { codigo: "a", reintentarDesde: null };
  assert.equal(atenderLectura({ ocupado: false, ultimo }, "a", 99_999), false);
  assert.equal(atenderLectura({ ocupado: false, ultimo }, "b", 0), true);
  assert.equal(atenderLectura({ ocupado: true, ultimo: null }, "b", 0), false);
});

test("una que falló se puede volver a probar pasado el plazo", () => {
  const estado = { ocupado: false, ultimo: { codigo: "a", reintentarDesde: 3000 } };
  assert.equal(atenderLectura(estado, "a", 2999), false);
  assert.equal(atenderLectura(estado, "a", 3000), true);
});
