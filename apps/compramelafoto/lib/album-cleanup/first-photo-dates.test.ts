import { strict as assert } from "node:assert";
import { test } from "node:test";
import { firstPhotoDates } from "./first-photo-dates.ts";

const ahora = new Date("2026-12-17T23:27:48.000Z");

test("con la primera foto, el álbum vence 30 días después", () => {
  const datos = firstPhotoDates({ firstPhotoDate: null }, ahora);
  assert.deepEqual(datos, {
    firstPhotoDate: ahora,
    expiresAt: new Date("2027-01-16T23:27:48.000Z"),
  });
});

test("el vencimiento se fija aunque la base ya traiga uno (la columna nunca viene vacía)", () => {
  // La columna `expiresAt` tiene `@default(now())`: al crear el álbum ya vale la fecha de
  // creación. Antes sólo se completaba "si estaba vacía", y nunca lo estaba.
  const datos = firstPhotoDates({ firstPhotoDate: null }, ahora);
  assert.ok(datos.expiresAt);
  assert.ok(datos.expiresAt.getTime() > ahora.getTime());
});

test("si el álbum ya tenía fotos, no se toca nada", () => {
  const datos = firstPhotoDates({ firstPhotoDate: new Date("2026-12-01T10:00:00.000Z") }, ahora);
  assert.deepEqual(datos, {});
});
