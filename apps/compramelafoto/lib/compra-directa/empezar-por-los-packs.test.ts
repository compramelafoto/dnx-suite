import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { debeMostrarLosPacks } from "./empezar-por-los-packs";

const base = { hasPhotos: true, hayPacksVigentes: true, esDelFotografo: false, searchParams: {} };

describe("debeMostrarLosPacks", () => {
  it("sin packs vigentes muestra la galería, con o sin fotos", () => {
    assert.equal(debeMostrarLosPacks({ ...base, hayPacksVigentes: false }), false);
    assert.equal(debeMostrarLosPacks({ ...base, hayPacksVigentes: false, hasPhotos: false }), false);
  });

  it("con packs vigentes muestra los packs antes y después de subir las fotos", () => {
    assert.equal(debeMostrarLosPacks({ ...base, hasPhotos: false }), true);
    assert.equal(debeMostrarLosPacks(base), true);
  });

  it("con fotos, el fotógrafo ve la galería", () => {
    assert.equal(debeMostrarLosPacks({ ...base, esDelFotografo: true }), false);
  });

  it("con fotos, los links al canje, la vista del fotógrafo o una carpeta abren la galería", () => {
    for (const searchParams of [
      { canje: "1" },
      { preventaPackToken: "x" },
      { vista: "cliente" },
      { folderId: "3" },
      { folder: "salon" },
    ]) {
      assert.equal(debeMostrarLosPacks({ ...base, searchParams }), false);
    }
  });
});

it("con packs vigentes, «ver productos» sigue en los packs", () => {
  assert.equal(debeMostrarLosPacks({ ...base, searchParams: { ver: "productos" } }), true);
});

it("con las fotos subidas, «Quiero ver las fotos primero» abre la galería", () => {
  assert.equal(debeMostrarLosPacks({ ...base, searchParams: { ver: "fotos" } }), false);
  assert.equal(debeMostrarLosPacks({ ...base, searchParams: { ver: ["fotos"] } }), false);
});

it("sin fotos subidas, «ver fotos» sigue en los packs (no hay nada que mirar)", () => {
  assert.equal(debeMostrarLosPacks({ ...base, hasPhotos: false, searchParams: { ver: "fotos" } }), true);
});
