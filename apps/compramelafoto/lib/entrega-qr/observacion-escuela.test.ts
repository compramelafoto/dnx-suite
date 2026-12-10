import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { observacionEnEscuela } from "./observacion-escuela";

// 2026-12-05 17:05 UTC = 14:05 en Argentina (UTC-3).
const at = new Date("2026-12-05T17:05:00Z");

describe("observacionEnEscuela", () => {
  it("en «Para entregar» muestra quién y cuándo, en hora argentina", () => {
    assert.deepEqual(observacionEnEscuela("PARA_ENTREGAR", { nombre: "Ana Pérez", at }), {
      texto: "En poder de la escuela · Ana Pérez · 05/12 14:05",
      revisar: false,
    });
  });

  it("en «Listo para retirar» se muestra igual que en «Para entregar»", () => {
    assert.equal(observacionEnEscuela("LISTO_PARA_RETIRAR", { nombre: "Ana Pérez", at })?.revisar, false);
  });

  it("en un paso anterior avisa que hay que revisar", () => {
    for (const paso of ["POR_CANJEAR", "REVISAR_DISENO", "CAMBIOS_PEDIDOS", "PARA_IMPRIMIR", "EN_IMPRENTA"] as const) {
      const r = observacionEnEscuela(paso, { nombre: "Ana", at });
      assert.equal(r?.revisar, true, paso);
      assert.match(r!.texto, /^En poder de la escuela · Ana · 05\/12 14:05$/);
    }
  });

  it("no muestra nada si ya está entregado, está fuera del embudo o no hay evento", () => {
    assert.equal(observacionEnEscuela("ENTREGADO", { nombre: "Ana", at }), null);
    assert.equal(observacionEnEscuela("CANCELADO", { nombre: "Ana", at }), null);
    assert.equal(observacionEnEscuela("PAGO_PENDIENTE", { nombre: "Ana", at }), null);
    assert.equal(observacionEnEscuela("PARA_ENTREGAR", null), null);
    assert.equal(observacionEnEscuela("PARA_ENTREGAR", undefined), null);
  });
});
