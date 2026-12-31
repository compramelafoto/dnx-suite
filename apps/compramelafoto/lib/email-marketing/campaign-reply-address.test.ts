import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReplyAddress, sendIdFromRecipients, stripQuotedReply } from "./campaign-reply-address";

test("la dirección de respuesta lleva el envío firmado y se lee de vuelta", () => {
  const a = buildReplyAddress("clx123abc", "secreto");
  assert.match(a, /^respuestas\+clx123abc\.[a-f0-9]{12}@compramelafoto\.com$/);
  assert.equal(sendIdFromRecipients(["info@compramelafoto.com", `Ana <${a.toUpperCase()}>`], "secreto"), "clx123abc");
  assert.equal(sendIdFromRecipients([a], "otro"), null);
  assert.equal(sendIdFromRecipients(["respuestas+clx123abc.000000000000@compramelafoto.com"], "secreto"), null);
});

test("saca la cita del correo anterior", () => {
  assert.equal(stripQuotedReply("Sí, me interesa!\n\nEl lun, 4 dic 2026 a las 10:00, Ana escribió:\n> Hola"), "Sí, me interesa!");
  assert.equal(stripQuotedReply("Dale\n> citado"), "Dale");
  assert.equal(stripQuotedReply("> sólo cita"), "> sólo cita");
});
