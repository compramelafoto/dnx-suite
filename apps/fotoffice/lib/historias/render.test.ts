import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { PLANTILLAS } from "./collages/plantillas";
import { dibujarCollage } from "./render";

async function foto(w: number, h: number, color: string): Promise<Buffer> {
  return sharp({ create: { width: w, height: h, channels: 3, background: color } }).jpeg().toBuffer();
}

describe("dibujarCollage", () => {
  it("devuelve un JPEG de 1080×1920 con 3 fotos", async () => {
    const plantilla = PLANTILLAS.find((p) => p.fotos === 3)!;
    const fotos = [await foto(1200, 800, "#c33"), await foto(800, 1200, "#3c3"), await foto(1000, 1000, "#33c")];
    const bytes = await dibujarCollage({ plantilla, fotos, nombre: null, frase: "Una noche para recordar", cuenta: "ESTUDIO" });
    const meta = await sharp(bytes).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(1080);
    expect(meta.height).toBe(1920);
  }, 20000);

  it("falla si faltan fotos", async () => {
    const plantilla = PLANTILLAS.find((p) => p.fotos === 3)!;
    await expect(dibujarCollage({ plantilla, fotos: [await foto(100, 100, "#999")], nombre: "X", frase: "f", cuenta: "FOTOGRAFIA" })).rejects.toThrow();
  });
});
