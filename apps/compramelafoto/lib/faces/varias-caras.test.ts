import assert from "node:assert/strict";
import { it } from "node:test";
import sharp from "sharp";
import { buscarVariasCaras, carasPrincipales, recortarCara, type CajaDeCara } from "./varias-caras";

const ROJA: CajaDeCara = { left: 0.1, top: 0.2, width: 0.2, height: 0.4 };
const VERDE: CajaDeCara = { left: 0.32, top: 0.3, width: 0.15, height: 0.3 };
const AZUL: CajaDeCara = { left: 0.7, top: 0.3, width: 0.1, height: 0.2 };

/** Foto de prueba de 1000x500 con un bloque de color en el lugar de cada cara. */
async function foto(caras: [CajaDeCara, string][]): Promise<Uint8Array> {
  const img = await sharp({ create: { width: 1000, height: 500, channels: 3, background: "#ffffff" } })
    .composite(
      caras.map(([c, color]) => ({
        input: {
          create: { width: Math.round(c.width * 1000), height: Math.round(c.height * 500), channels: 3 as const, background: color },
        },
        left: Math.round(c.left * 1000),
        top: Math.round(c.top * 500),
      }))
    )
    .png()
    .toBuffer();
  return new Uint8Array(img);
}

/** Qué colores quedan a la vista en el recorte. */
async function colores(img: Uint8Array) {
  const { data, info } = await sharp(img).raw().toBuffer({ resolveWithObject: true });
  const vistos = { rojo: 0, verde: 0, azul: 0 };
  for (let i = 0; i < data.length; i += info.channels) {
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
    if (r > 180 && g < 70 && b < 70) vistos.rojo += 1;
    if (g > 180 && r < 70 && b < 70) vistos.verde += 1;
    if (b > 180 && r < 70 && g < 70) vistos.azul += 1;
  }
  return vistos;
}

it("la gente del fondo no se busca; quien está más lejos del celular, sí", () => {
  const fondo: CajaDeCara = { left: 0.9, top: 0.1, width: 0.03, height: 0.06 };
  assert.deepEqual(carasPrincipales([fondo, AZUL, ROJA, VERDE]), [ROJA, VERDE, AZUL]);
  assert.deepEqual(carasPrincipales([]), []);
});

it("cada recorte muestra una sola cara, aunque estén pegadas", async () => {
  const img = await foto([[ROJA, "#ff0000"], [VERDE, "#00ff00"], [AZUL, "#0000ff"]]);
  const todas = [ROJA, VERDE, AZUL];
  const verde = await colores(await recortarCara(img, VERDE, todas));
  assert.ok(verde.verde > 1000);
  assert.equal(verde.rojo, 0);
  assert.equal(verde.azul, 0);
  const roja = await colores(await recortarCara(img, ROJA, todas));
  assert.ok(roja.rojo > 1000);
  assert.equal(roja.verde, 0);
});

it("si las cajas se pisan, la cara buscada queda entera", async () => {
  const encima: CajaDeCara = { left: 0.25, top: 0.2, width: 0.2, height: 0.4 };
  const img = await foto([[ROJA, "#ff0000"]]);
  const sola = await colores(await recortarCara(img, ROJA, [ROJA]));
  const conOtra = await colores(await recortarCara(img, ROJA, [ROJA, encima]));
  assert.ok(Math.abs(sola.rojo - conOtra.rojo) < sola.rojo * 0.03);
});

it("una cara en el borde no rompe el recorte y una chica se agranda", async () => {
  const esquina: CajaDeCara = { left: -0.02, top: 0.9, width: 0.06, height: 0.14 };
  const meta = await sharp(await recortarCara(await foto([]), esquina, [esquina])).metadata();
  assert.ok(Math.min(meta.width!, meta.height!) >= 239);
});

it("junta las fotos de cualquiera de las personas, sin repetir", async () => {
  const img = await foto([]);
  const respuestas = [
    [{ rekognitionFaceId: "mama-sola", similarity: 99 }, { rekognitionFaceId: "x", similarity: 81 }],
    [{ rekognitionFaceId: "hijo-solo", similarity: 97 }, { rekognitionFaceId: "x", similarity: 90 }],
  ];
  let i = 0;
  const r = await buscarVariasCaras(img, [ROJA, VERDE], [ROJA, VERDE], async () => respuestas[i++]!);
  assert.deepEqual(r.map((c) => c.rekognitionFaceId).sort(), ["hijo-solo", "mama-sola", "x"]);
  assert.equal(r.find((c) => c.rekognitionFaceId === "x")?.similarity, 90);
});

it("una cara ilegible no frena a las demás, pero una falla de Amazon sí", async () => {
  const img = await foto([]);
  const error = (name: string) => Object.assign(new Error(name), { name });
  let i = 0;
  const r = await buscarVariasCaras(img, [ROJA, VERDE], [ROJA, VERDE], async () => {
    if (i++ === 0) throw error("InvalidParameterException");
    return [{ rekognitionFaceId: "hijo", similarity: 95 }];
  });
  assert.deepEqual(r.map((c) => c.rekognitionFaceId), ["hijo"]);
  await assert.rejects(
    buscarVariasCaras(img, [ROJA], [ROJA], async () => {
      throw error("ThrottlingException");
    })
  );
});
