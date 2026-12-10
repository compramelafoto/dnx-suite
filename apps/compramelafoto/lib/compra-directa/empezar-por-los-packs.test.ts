import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { debeMostrarLosPacks, linkProductosSueltos } from "./empezar-por-los-packs";
import { debeEmpezarPorLosProductos } from "./empezar-por-productos";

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

  it("con fotos, los links a fotos, productos, canje o carpeta abren la galería", () => {
    for (const searchParams of [
      { ver: "fotos" },
      { ver: "productos" },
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

describe("linkProductosSueltos", () => {
  it("agrega ver=productos al link de la galería", () => {
    assert.equal(linkProductosSueltos("/album/nazaret"), "/album/nazaret?ver=productos");
    assert.equal(linkProductosSueltos("/album/nazaret?x=1"), "/album/nazaret?x=1&ver=productos");
  });

  it("con ver=productos, el álbum con fotos ocultas sigue empezando por los productos", () => {
    assert.equal(
      debeEmpezarPorLosProductos({
        hiddenPhotosEnabled: true,
        initialHasGrant: false,
        photographerBypassGrant: false,
        singlesPurchaseReady: true,
        isAccessBlocked: false,
        intl: false,
        searchParams: { ver: "productos" },
      })
    , true);
  });
});
