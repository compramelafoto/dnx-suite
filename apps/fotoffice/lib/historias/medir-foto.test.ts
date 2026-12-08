import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { distanciaHash, medirFoto, muestrear } from "./medir-foto";

async function lisa(r: number, g: number, b: number, ancho = 200, alto = 150) {
  return sharp({ create: { width: ancho, height: alto, channels: 3, background: { r, g, b } } })
    .jpeg()
    .toBuffer();
}

async function tablero(ancho = 240, alto = 160, lado = 10) {
  const raw = Buffer.alloc(ancho * alto * 3);
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      const v = (Math.floor(x / lado) + Math.floor(y / lado)) % 2 === 0 ? 230 : 25;
      const i = (y * ancho + x) * 3;
      raw[i] = raw[i + 1] = raw[i + 2] = v;
    }
  }
  return sharp(raw, { raw: { width: ancho, height: alto, channels: 3 } }).png().toBuffer();
}

describe("medirFoto", () => {
  it("una imagen negra tiene brillo casi cero", async () => {
    const m = await medirFoto(await lisa(0, 0, 0));
    expect(m.brillo).toBeLessThan(10);
    expect(m.ancho).toBe(200);
    expect(m.alto).toBe(150);
  });

  it("una imagen blanca tiene brillo alto", async () => {
    const m = await medirFoto(await lisa(255, 255, 255));
    expect(m.brillo).toBeGreaterThan(245);
  });

  it("el tablero nítido tiene más nitidez que el mismo desenfocado", async () => {
    const nitida = await tablero();
    const borrosa = await sharp(nitida).blur(8).png().toBuffer();
    const a = await medirFoto(nitida);
    const b = await medirFoto(borrosa);
    expect(a.nitidez).toBeGreaterThan(b.nitidez * 2);
  });

  it("dos copias de la misma imagen dan el mismo hash", async () => {
    const t = await tablero();
    const a = await medirFoto(t);
    const b = await medirFoto(Buffer.from(t));
    expect(a.hash).toBe(b.hash);
    expect(distanciaHash(a.hash, b.hash)).toBe(0);
  });

  it("respeta la orientación EXIF al informar ancho y alto", async () => {
    const girada = await sharp(await lisa(100, 100, 100, 200, 100))
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const m = await medirFoto(girada);
    expect(m.ancho).toBe(100);
    expect(m.alto).toBe(200);
  });
});

describe("distanciaHash", () => {
  it("cuenta los bits distintos", () => {
    expect(distanciaHash(0n, 0n)).toBe(0);
    expect(distanciaHash(0b1011n, 0b0001n)).toBe(2);
    expect(distanciaHash(0n, (1n << 64n) - 1n)).toBe(64);
  });
});

describe("muestrear", () => {
  it("reparte 10 de 100 a lo largo, crecientes, de punta a punta", () => {
    const todo = Array.from({ length: 100 }, (_, i) => i);
    const r = muestrear(todo, 10);
    expect(r).toHaveLength(10);
    for (let i = 1; i < r.length; i++) expect(r[i]).toBeGreaterThan(r[i - 1]);
    expect(r[0]).toBeLessThan(10);
    expect(r[9]).toBeGreaterThan(89);
  });

  it("si piden más de los que hay, devuelve todos", () => {
    expect(muestrear([1, 2, 3], 5)).toEqual([1, 2, 3]);
    expect(muestrear([1, 2, 3], 3)).toEqual([1, 2, 3]);
  });

  it("n <= 0 devuelve vacío", () => {
    expect(muestrear([1, 2, 3], 0)).toEqual([]);
  });
});
