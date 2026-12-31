import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isAlbumPrintsSalesReady } from "@/lib/albums/album-sales-readiness";

describe("impresas listas en un álbum de otro país", () => {
  it("no exige margen ni laboratorio si tiene productos propios", () => {
    assert.equal(isAlbumPrintsSalesReady({ enablePrintedPhotos: true, currency: "MXN", hasActivePrintProducts: true }), true);
    assert.equal(isAlbumPrintsSalesReady({ enablePrintedPhotos: true, currency: "MXN" }), true);
  });
  it("sin productos en su moneda no está lista", () => {
    assert.equal(isAlbumPrintsSalesReady({ enablePrintedPhotos: true, currency: "CLP", hasActivePrintProducts: false }), false);
  });
  it("en pesos sigue exigiendo el margen", () => {
    assert.equal(isAlbumPrintsSalesReady({ enablePrintedPhotos: true, currency: "ARS" }), false);
    assert.equal(isAlbumPrintsSalesReady({ enablePrintedPhotos: true }), false);
  });
});
