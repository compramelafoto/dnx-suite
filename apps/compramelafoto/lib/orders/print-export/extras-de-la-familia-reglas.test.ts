import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { asignarExtrasACanjes, esTamanoDeCopia, unirCopiasIguales } from "./extras-de-la-familia-reglas";

const d = (s: string) => new Date(s);

describe("asignarExtrasACanjes", () => {
  it("una familia con dos hijos: la compra va al canje hecho justo antes", () => {
    const canjes = [
      { id: 7094, email: "familia@ejemplo.com", createdAt: d("2026-11-26T22:06:05Z") }, // hijo 1, Sala 3B
      { id: 7421, email: "Familia@Ejemplo.com ", createdAt: d("2026-12-02T01:42:21Z") }, // hijo 2, Sala 4A
    ];
    const extras = [{ id: 7096, email: "familia@ejemplo.com", createdAt: d("2026-11-26T22:12:41Z") }];
    assert.equal(asignarExtrasACanjes(canjes, extras).get(7096), 7094);
  });

  it("compra hecha antes de canjear: va al primer canje de la familia", () => {
    const canjes = [{ id: 10, email: "a@b.com", createdAt: d("2026-11-27T00:00:00Z") }];
    const extras = [{ id: 5, email: "a@b.com", createdAt: d("2026-11-20T00:00:00Z") }];
    assert.equal(asignarExtrasACanjes(canjes, extras).get(5), 10);
  });

  it("un correo sin canje en el álbum no se asigna (sigue por Impresiones)", () => {
    const canjes = [{ id: 10, email: "a@b.com", createdAt: d("2026-11-27T00:00:00Z") }];
    const extras = [{ id: 5, email: "otro@b.com", createdAt: d("2026-11-28T00:00:00Z") }];
    assert.equal(asignarExtrasACanjes(canjes, extras).has(5), false);
  });
});

describe("unirCopiasIguales", () => {
  it("suma la copia del pack y la extra de la misma foto y medida", () => {
    const r = unirCopiasIguales([
      { photoId: 1, quantity: 1, size: "15x21 cm", finish: "MATE" },
      { photoId: 2, quantity: 1, size: "15x21 cm", finish: "MATE" },
      { photoId: 1, quantity: 2, size: "15x21 cm ", finish: "mate" },
    ]);
    assert.deepEqual(r, [
      { photoId: 1, quantity: 3, size: "15x21 cm", finish: "MATE" },
      { photoId: 2, quantity: 1, size: "15x21 cm", finish: "MATE" },
    ]);
  });
});

describe("esTamanoDeCopia", () => {
  it("distingue copias de libritos", () => {
    assert.equal(esTamanoDeCopia("15x21 cm"), true);
    assert.equal(esTamanoDeCopia("10 x 15"), true);
    assert.equal(esTamanoDeCopia("Librito"), false);
    assert.equal(esTamanoDeCopia(null), false);
  });
});
