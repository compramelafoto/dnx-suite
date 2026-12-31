import test from "node:test";
import assert from "node:assert/strict";
import { puedeVer } from "./acceso-reglas";

const ajuste = (value: string, isActive = true) => ({ value, isActive });
const PILOTO = '{"mode":"pilot","userIds":[7]}';

test("sin ajuste guardado no la ve nadie", () => assert.equal(puedeVer(null, 7), false));
test("en prueba la ven sólo las cuentas de la lista", () => {
  assert.equal(puedeVer(ajuste(PILOTO), 7), true);
  assert.equal(puedeVer(ajuste(PILOTO), 8), false);
});
test("abierta para todos", () => assert.equal(puedeVer(ajuste('{"mode":"all","userIds":[]}'), 8), true));
test("con el ajuste apagado no la ve nadie", () => assert.equal(puedeVer(ajuste(PILOTO, false), 7), false));
test("con un ajuste roto no la ve nadie", () => assert.equal(puedeVer(ajuste("{mal"), 7), false));
