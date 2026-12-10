import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { textosDeCompra } from "./textos-de-compra";

describe("textosDeCompra", () => {
  it("antes de subir fotos sigue hablando de preventa", () => {
    const t = textosDeCompra({ fotosPublicadas: false, cantidadDePacks: 1 });
    assert.equal(t.etiqueta, "Preventa");
    assert.equal(t.botonComprar, "Comprar preventa");
    assert.ok(t.pasos.map((p) => p.title).includes("Se hace la sesión"));
  });

  it("con las fotos subidas no promete una sesión ni habla de reservar", () => {
    const t = textosDeCompra({ fotosPublicadas: true, cantidadDePacks: 1 });
    assert.equal(t.etiqueta, "Packs");
    assert.equal(t.botonComprar, "Comprar pack");
    const todo = JSON.stringify(t).toLowerCase();
    assert.ok(!todo.includes("preventa"));
    assert.ok(!todo.includes("reserv"));
    assert.ok(!todo.includes("sesión"));
  });

  it("cuenta las opciones cuando hay más de un pack", () => {
    assert.ok(textosDeCompra({ fotosPublicadas: true, cantidadDePacks: 3 }).bajada.includes("3 opciones"));
    assert.ok(textosDeCompra({ fotosPublicadas: false, cantidadDePacks: 2 }).bajada.includes("2 opciones"));
  });
});
