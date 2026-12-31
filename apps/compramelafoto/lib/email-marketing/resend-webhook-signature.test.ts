import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { verifyResendWebhook } from "./resend-webhook-signature";

const secret = "whsec_" + Buffer.from("clave-de-prueba-123").toString("base64");
const sign = (id: string, ts: string, body: string) =>
  "v1," + createHmac("sha256", Buffer.from("clave-de-prueba-123")).update(`${id}.${ts}.${body}`).digest("base64");

test("acepta la firma correcta y rechaza cuerpo cambiado, firma vieja o vacía", () => {
  const body = '{"type":"email.bounced"}';
  const ok = { secret, id: "msg_1", timestamp: "1000", signature: sign("msg_1", "1000", body), body, nowSeconds: 1010 };
  assert.equal(verifyResendWebhook(ok), true);
  assert.equal(verifyResendWebhook({ ...ok, signature: `v1,xxx ${ok.signature}` }), true);
  assert.equal(verifyResendWebhook({ ...ok, body: body + " " }), false);
  assert.equal(verifyResendWebhook({ ...ok, nowSeconds: 5000 }), false);
  assert.equal(verifyResendWebhook({ ...ok, signature: null }), false);
});
