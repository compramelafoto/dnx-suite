import { strict as assert } from "node:assert";
import { test } from "node:test";
import { createFacePacer, isRekognitionThrottle } from "./face-pacer.ts";

test("cuando Amazon rechaza por velocidad, pide menos caras y espera más", () => {
  const pacer = createFacePacer();
  const antes = pacer.batchSize;
  const espera1 = pacer.onThrottle();
  assert.equal(pacer.batchSize, Math.floor(antes / 2));
  const espera2 = pacer.onThrottle();
  assert.ok(espera2 > espera1);
});

test("nunca baja de una cara ni espera más de 10 segundos", () => {
  const pacer = createFacePacer();
  let espera = 0;
  for (let i = 0; i < 30; i++) espera = pacer.onThrottle();
  assert.equal(pacer.batchSize, 1);
  assert.equal(espera, 10_000);
});

test("cuando Amazon acepta, vuelve a crecer de a poco y hasta 1000", () => {
  const pacer = createFacePacer();
  for (let i = 0; i < 10; i++) pacer.onThrottle();
  pacer.onSuccess();
  assert.equal(pacer.batchSize, 2);
  for (let i = 0; i < 100; i++) pacer.onSuccess();
  assert.equal(pacer.batchSize, 1000);
});

test("distingue un rechazo por velocidad de una caída", () => {
  assert.equal(isRekognitionThrottle({ name: "ProvisionedThroughputExceededException" }), true);
  assert.equal(isRekognitionThrottle({ name: "ThrottlingException" }), true);
  assert.equal(isRekognitionThrottle({ name: "AccessDeniedException" }), false);
  assert.equal(isRekognitionThrottle(null), false);
});
