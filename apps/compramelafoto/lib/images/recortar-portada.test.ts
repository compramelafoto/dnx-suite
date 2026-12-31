import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { recortarPortada } from "./recortar-portada";

/** Foto que se ve vertical (400×600): mitad de arriba roja y mitad de abajo azul. */
async function fotoVertical(orientacion: 1 | 6 | 8): Promise<Buffer> {
  const derecha = await sharp({
    create: { width: 400, height: 600, channels: 3, background: { r: 255, g: 0, b: 0 } },
  })
    .composite([
      {
        input: { create: { width: 400, height: 300, channels: 3, background: { r: 0, g: 0, b: 255 } } },
        left: 0,
        top: 300,
      },
    ])
    .png()
    .toBuffer();
  // Las cámaras guardan la foto acostada y anotan el giro en el EXIF.
  const giroAlGuardar = { 1: 0, 6: 270, 8: 90 }[orientacion];
  return sharp(derecha)
    .rotate(giroAlGuardar)
    .withMetadata({ orientation: orientacion })
    .jpeg({ quality: 95 })
    .toBuffer();
}

async function colorMedio(imagen: Buffer) {
  const { channels } = await sharp(imagen).stats();
  return { rojo: channels[0].mean, azul: channels[2].mean };
}

for (const orientacion of [1, 6, 8] as const) {
  test(`recorta el cuadrado del centro de una foto vertical (EXIF ${orientacion})`, async () => {
    const salida = await recortarPortada(
      await fotoVertical(orientacion),
      { x: 0, y: 16.67, width: 100, height: 66.67 },
      120
    );
    const meta = await sharp(salida).metadata();
    assert.equal(meta.width, 120);
    assert.equal(meta.height, 120);
  });

  test(`respeta la zona elegida por el fotógrafo (EXIF ${orientacion})`, async () => {
    const foto = await fotoVertical(orientacion);
    const arriba = await colorMedio(await recortarPortada(foto, { x: 10, y: 5, width: 60, height: 40 }, 120));
    const abajo = await colorMedio(await recortarPortada(foto, { x: 10, y: 55, width: 60, height: 40 }, 120));
    assert.ok(arriba.rojo > 200 && arriba.azul < 50, JSON.stringify(arriba));
    assert.ok(abajo.azul > 200 && abajo.rojo < 50, JSON.stringify(abajo));
  });
}

test("un recorte pegado al borde no se sale de la imagen", async () => {
  const salida = await recortarPortada(
    await fotoVertical(6),
    { x: 100, y: 100, width: 50, height: 50 },
    120
  );
  assert.equal((await sharp(salida).metadata()).width, 120);
});

test("sin recorte usa el centro de la foto", async () => {
  const salida = await recortarPortada(await fotoVertical(6), null, 120);
  assert.equal((await sharp(salida).metadata()).height, 120);
});
