import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { accessTokenHint, commissionExample, salesCovered } from "./intl-help";

describe("commissionExample", () => {
  it("suma el 15 % al precio y esa es la comisión que se descuenta", () => {
    assert.deepEqual(commissionExample(1000), { priceUsdCents: 1000, commissionUsdCents: 150, clientPaysUsdCents: 1150 });
  });
});

describe("salesCovered", () => {
  it("cuenta cuántas comisiones entran en el saldo", () => {
    assert.equal(salesCovered(2500, 1000), 16);
    assert.equal(salesCovered(0, 1000), 0);
  });
  it("no divide por cero con precio cero", () => {
    assert.equal(salesCovered(2500, 0), 0);
  });
});

describe("accessTokenHint", () => {
  it("no dice nada con el campo vacío o un Access Token de producción", () => {
    assert.equal(accessTokenHint(""), null);
    assert.equal(accessTokenHint("APP_USR-1234567890123456-120912-0123456789abcdef0123456789abcdef-123456789"), null);
  });
  it("avisa si pegaron la credencial de prueba", () => {
    assert.match(accessTokenHint("TEST-1234567890123456-120912-abc-123") ?? "", /prueba/);
  });
  it("avisa si pegaron la Public Key", () => {
    assert.match(accessTokenHint("APP_USR-0a1b2c3d-1234-4abc-9def-0123456789ab") ?? "", /Public Key/);
  });
  it("avisa si no empieza con APP_USR-", () => {
    assert.match(accessTokenHint("hola") ?? "", /APP_USR-/);
  });
});
