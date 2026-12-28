import test from "node:test";
import assert from "node:assert/strict";
import { FOTOS_GRATIS_INVITADOS, conservarFotosGratis, tieneFotosGratis } from "./regla";

test("sin ajustes o sin la marca, el álbum no regala fotos", () => {
  assert.equal(tieneFotosGratis(null), false);
  assert.equal(tieneFotosGratis({ allowedCapabilities: ["DIGITAL_SALES"] }), false);
  assert.equal(tieneFotosGratis({ allowedCapabilities: [FOTOS_GRATIS_INVITADOS] }), true);
});

test("guardar las ventas desde el panel no pierde ni agrega la marca", () => {
  assert.deepEqual(conservarFotosGratis(["DIGITAL_SALES"], [FOTOS_GRATIS_INVITADOS]), ["DIGITAL_SALES", FOTOS_GRATIS_INVITADOS]);
  assert.deepEqual(conservarFotosGratis([FOTOS_GRATIS_INVITADOS], []), []);
});
