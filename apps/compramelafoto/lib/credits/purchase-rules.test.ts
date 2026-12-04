import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildCreditsReference,
  creditFromPayment,
  DEFAULT_ARS_PACKS,
  parseArsPacks,
  parseCreditsReference,
  validArsPurchase,
} from "./purchase-rules";

test("montos sugeridos: lee la configuración y descarta lo inválido", () => {
  assert.deepEqual(parseArsPacks("[60000, 15000, 30000, 15000]"), [15000, 30000, 60000]);
  assert.deepEqual(parseArsPacks("[100, 20000]"), [20000]);
  assert.deepEqual(parseArsPacks("basura"), DEFAULT_ARS_PACKS);
  assert.deepEqual(parseArsPacks(null), DEFAULT_ARS_PACKS);
  assert.equal(validArsPurchase(14999), false);
  assert.equal(validArsPurchase(15000), true);
});

test("la referencia no lleva ':' y se lee de vuelta", () => {
  const ref = buildCreditsReference(1087, "a1-b2-c3");
  assert.equal(ref, "credits_1087_a1b2c3");
  assert.ok(!ref.includes(":"));
  assert.deepEqual(parseCreditsReference(ref), { userId: 1087 });
  assert.equal(parseCreditsReference("123"), null);
  assert.equal(parseCreditsReference("credits:1:x"), null);
});

test("acredita sólo pagos aprobados en pesos, por lo realmente pagado, una vez por pago", () => {
  const pay = { id: 555, status: "approved", currency_id: "ARS", transaction_amount: 30000, external_reference: "credits_7_abc" };
  assert.deepEqual(creditFromPayment(pay), { ok: true, userId: 7, amountMinor: 3_000_000, externalRef: "mp:555", paidPesos: 30000 });
  assert.equal(creditFromPayment({ ...pay, status: "pending" }).ok, false);
  assert.equal(creditFromPayment({ ...pay, currency_id: "USD" }).ok, false);
  assert.equal(creditFromPayment({ ...pay, transaction_amount: 100 }).ok, false);
  assert.equal(creditFromPayment({ ...pay, external_reference: "42" }).ok, false);
});
