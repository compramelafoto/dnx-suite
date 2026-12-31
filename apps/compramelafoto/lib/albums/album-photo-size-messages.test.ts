import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatPhotoMb,
  isPhotoSizeError,
  oversizedBatchMessage,
  oversizedNotReducibleMessage,
  uploadFailureSummary,
} from "./album-photo-size-messages";

const MB = 1024 * 1024;

test("el peso se muestra en megas con coma", () => {
  assert.equal(formatPhotoMb(14.24 * MB), "14,2 MB");
});

test("el aviso de tanda nombra cada foto con su peso y el máximo", () => {
  const msg = oversizedBatchMessage([{ name: "boda.png", size: 14.2 * MB }], 10);
  assert.match(msg, /No se subió ninguna foto/);
  assert.match(msg, /1 foto pesa más de 10 MB, el máximo permitido por foto/);
  assert.match(msg, /boda\.png \(14,2 MB\)/);
  assert.match(msg, /menos de 10 MB/);
});

test("el aviso de tanda resume cuando son muchas", () => {
  const files = Array.from({ length: 7 }, (_, i) => ({ name: `f${i}.heic`, size: 12 * MB }));
  const msg = oversizedBatchMessage(files, 10);
  assert.match(msg, /7 fotos pesan más de 10 MB/);
  assert.match(msg, /y 2 más/);
});

test("el aviso de foto que no se pudo achicar se reconoce como error de peso", () => {
  const msg = oversizedNotReducibleMessage(10);
  assert.match(msg, /pesa más de 10 MB/);
  assert.ok(isPhotoSizeError(msg));
  assert.ok(isPhotoSizeError("El archivo supera el límite de 10MB."));
  assert.ok(!isPhotoSizeError("Error de red"));
});

test("el resumen separa las fotos pesadas de las otras fallas", () => {
  const pesada = { error: oversizedNotReducibleMessage(10) };
  const red = { error: "Error de red" };
  const msg = uploadFailureSummary(30, [pesada, pesada, red], 10);
  assert.match(msg, /Se subieron 30 foto\(s\)\./);
  assert.match(msg, /2 fotos no se subieron porque pesan más de 10 MB/);
  assert.match(msg, /1 foto no se pudo subir por otro motivo/);
});

test("si todo falló por otro motivo se muestra el error", () => {
  assert.equal(uploadFailureSummary(0, [{ error: "Error de red" }], 10), "No se pudo subir ninguna foto. Error de red");
});
