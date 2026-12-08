import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { PLANTILLAS } from "./collages/plantillas";
import { dibujarCollage } from "./render";

async function foto(w: number, h: number, color: string): Promise<Buffer> {
  return sharp({ create: { width: w, height: h, channels: 3, background: color } }).jpeg().toBuffer();
}

/**
 * Foto vertical más alta que 2:3 con una franja roja arriba (la «cabeza») y un cuadro blanco muy
 * llamativo abajo, que es lo que buscaría un recorte por atención.
 */
async function verticalConCabeza(): Promise<Buffer> {
  const franja = await sharp({ create: { width: 800, height: 120, channels: 3, background: "#ff0000" } }).png().toBuffer();
  const llamativo = await sharp({ create: { width: 500, height: 400, channels: 3, background: "#ffffff" } }).png().toBuffer();
  return sharp({ create: { width: 800, height: 1500, channels: 3, background: "#555555" } })
    .composite([
      { input: franja, left: 0, top: 0 },
      { input: llamativo, left: 150, top: 1050 },
    ])
    .jpeg()
    .toBuffer();
}

async function pixel(jpeg: Buffer, x: number, y: number): Promise<[number, number, number]> {
  const { data, info } = await sharp(jpeg).raw().toBuffer({ resolveWithObject: true });
  const i = (Math.round(y) * info.width + Math.round(x)) * info.channels;
  return [data[i]!, data[i + 1]!, data[i + 2]!];
}

describe("dibujarCollage", () => {
  it("devuelve un JPEG de 1080×1920 con 3 fotos", async () => {
    const plantilla = PLANTILLAS.find((p) => p.uso === "EVENTO" && p.fotos === 3)!;
    const fotos = plantilla.huecos.map((a) => (a === "VERTICAL" ? foto(800, 1200, "#3c3") : foto(1200, 800, "#c33")));
    const bytes = await dibujarCollage({ plantilla, fotos: await Promise.all(fotos), nombre: null, cuenta: "ESTUDIO" });
    const meta = await sharp(bytes).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(1080);
    expect(meta.height).toBe(1920);
  }, 20000);

  it("una vertical más alta que el hueco nunca pierde la parte de arriba", async () => {
    const plantilla = PLANTILLAS.find((p) => p.uso === "EVENTO" && p.fotos === 1 && p.huecos[0] === "VERTICAL")!;
    const hueco = plantilla.document.sides[0]!.blocks.find((b) => b.type === "image" && b.variableKey === "foto1")!;
    const bytes = await dibujarCollage({ plantilla, fotos: [await verticalConCabeza()], nombre: "XV Valen", cuenta: "ESTUDIO" });
    const [r, g, b] = await pixel(bytes, hueco.x + hueco.width / 2, hueco.y + 12);
    expect(r).toBeGreaterThan(200);
    expect(g).toBeLessThan(60);
    expect(b).toBeLessThan(60);
  }, 20000);

  it("dibuja una dedicatoria con título y nombre", async () => {
    const plantilla = PLANTILLAS.find((p) => p.uso === "DEDICATORIA")!;
    const bytes = await dibujarCollage({ plantilla, fotos: [await foto(800, 1200, "#777")], nombre: "Valen", titulo: "Felices 16", cuenta: "FOTOGRAFIA" });
    expect((await sharp(bytes).metadata()).height).toBe(1920);
  }, 20000);

  it("falla si faltan fotos", async () => {
    const plantilla = PLANTILLAS.find((p) => p.fotos >= 2)!;
    await expect(dibujarCollage({ plantilla, fotos: [await foto(100, 100, "#999")], nombre: "X", cuenta: "FOTOGRAFIA" })).rejects.toThrow();
  });
});
