import { test } from "node:test";
import assert from "node:assert/strict";
import { usesIntlWallet } from "./intl-eligibility";

test("con «todos», el saldo en dólares es sólo para fotógrafos de otros países", () => {
  const env = { CLF_INTL_PILOT_USER_IDS: "todos" };
  assert.equal(usesIntlWallet(5, "MX", env), true);
  assert.equal(usesIntlWallet(5, "CO", env), true);
  assert.equal(usesIntlWallet(5, "AR", env), false);
  assert.equal(usesIntlWallet(5, null, env), false);
  assert.equal(usesIntlWallet(null, "MX", env), false);
});

test("con la lista de números, vale para los anotados aunque sean de Argentina", () => {
  const env = { CLF_INTL_PILOT_USER_IDS: "1087,9" };
  assert.equal(usesIntlWallet(9, "AR", env), true);
  assert.equal(usesIntlWallet(1087, "CO", env), true);
  assert.equal(usesIntlWallet(5, "MX", env), false);
});
