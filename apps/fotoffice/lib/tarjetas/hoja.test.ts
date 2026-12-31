import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { dibujarHoja, HOJA } = await import("./hoja");

const FUENTE = "inter" as const; // incrustada: las pruebas no bajan nada de internet
const lisa = (r: number, g: number, b: number, w = 1500, h = 1000) =>
  sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } }).jpeg({ quality: 100 }).toBuffer();
const centrado = { zoom: 1, x: 0, y: 0 };
async function pixel(img: Buffer, x: number, y: number) {
  const { data, info } = await sharp(img).raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels;
  return [data[i]!, data[i + 1]!, data[i + 2]!];
}
const cerca = (a: number[], b: number[]) => a.forEach((n, i) => expect(Math.abs(n - b[i]!)).toBeLessThan(14));

describe("dibujarHoja", () => {
  it("sale en 13x18 a 300 ppp, sRGB, con cada foto en su lugar y márgenes blancos", async () => {
    const hoja = await dibujarHoja({ fotos: [{ imagen: await lisa(200, 0, 0), encuadre: centrado }, { imagen: await lisa(0, 0, 200), encuadre: centrado }], nombre: "Uma", fuente: FUENTE });
    const m = await sharp(hoja).metadata();
    expect(m).toMatchObject({ width: 1535, height: 2126, density: 300, format: "jpeg", space: "srgb" });
    cerca(await pixel(hoja, 5, 5), [255, 255, 255]);
    cerca(await pixel(hoja, 767, 480), [200, 0, 0]);
    cerca(await pixel(hoja, 767, 1530), [0, 0, 200]);
    cerca(await pixel(hoja, 20, 1062), [0, 0, 0]);
  });
  it("a media escala mide la mitad", async () => {
    const f = { imagen: await lisa(9, 9, 9), encuadre: centrado };
    expect(await sharp(await dibujarHoja({ fotos: [f, f], nombre: "Uma", escala: 0.5, fuente: FUENTE })).metadata()).toMatchObject({ width: 768, height: 1063 });
  });
  it("endereza una foto girada por EXIF", async () => {
    // En el archivo: arriba roja, abajo azul. Con orientación 6 (girar 90° horario) queda azul a la izquierda.
    const crudo = await sharp({ create: { width: 1000, height: 1500, channels: 3, background: { r: 200, g: 0, b: 0 } } })
      .composite([{ input: await lisa(0, 0, 200, 1000, 750), top: 750, left: 0 }]).withMetadata({ orientation: 6 }).jpeg({ quality: 100 }).toBuffer();
    const hoja = await dibujarHoja({ fotos: [{ imagen: crudo, encuadre: centrado }, { imagen: crudo, encuadre: centrado }], nombre: "Uma", fuente: FUENTE });
    cerca(await pixel(hoja, 200, 480), [0, 0, 200]);
    cerca(await pixel(hoja, 1330, 480), [200, 0, 0]);
  });
  it("el encuadre −1 muestra la parte de arriba de una vertical", async () => {
    const vertical = await sharp({ create: { width: 1000, height: 1500, channels: 3, background: { r: 0, g: 160, b: 0 } } })
      .composite([{ input: await lisa(200, 0, 0, 1000, 750), top: 0, left: 0 }]).jpeg({ quality: 100 }).toBuffer();
    const hoja = await dibujarHoja({ fotos: [{ imagen: vertical, encuadre: { zoom: 1, x: 0, y: -1 } }, { imagen: vertical, encuadre: { zoom: 1, x: 0, y: 1 } }], nombre: "Uma", fuente: FUENTE });
    cerca(await pixel(hoja, 767, 130), [200, 0, 0]);
    cerca(await pixel(hoja, 767, 1880), [0, 160, 0]);
  });
  it("un nombre largo se achica y no invade el Instagram", async () => {
    const f = { imagen: await lisa(255, 255, 255), encuadre: centrado };
    const hoja = await dibujarHoja({ fotos: [f, f], nombre: "Maximiliana Guillermina Wenceslada", fuente: FUENTE });
    const { data } = await sharp(hoja).extract({ left: 785, top: 890, width: 20, height: 110 }).greyscale().raw().toBuffer({ resolveWithObject: true });
    expect(Math.min(...data)).toBeGreaterThan(240);
    const texto = await sharp(hoja).extract({ left: HOJA.nombreX, top: 900, width: 580, height: 90 }).greyscale().raw().toBuffer();
    expect(Math.min(...texto)).toBeLessThan(80);
  });
  it("sin nombre dibuja la hoja igual (para la vista previa)", async () => {
    const f = { imagen: await lisa(9, 9, 9), encuadre: centrado };
    expect((await dibujarHoja({ fotos: [f, f], nombre: "", escala: 0.5, fuente: FUENTE })).length).toBeGreaterThan(1000);
  });
});
