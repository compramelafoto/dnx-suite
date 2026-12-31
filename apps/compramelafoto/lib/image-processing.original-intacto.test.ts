import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

const subidas: Array<{ body: Buffer; key: string; contentType: string }> = [];
vi.mock("./r2-client", () => ({
  uploadToR2: async (body: Buffer, key: string, contentType: string) => {
    subidas.push({ body, key, contentType });
    return { key, url: `https://r2.test/${key}` };
  },
  generateR2Key: (name: string, prefix: string) => `${prefix}/${name}`,
  getPublicUrl: (key: string) => `https://r2.test/${key}`,
}));

// La tipografía de la marca de agua tiene su propia prueba (`watermark-sin-tipografias`).
vi.mock("@repo/design-studio", () => ({
  trazosDeTexto: () => ({ d: "M0 0L10 0L10 10Z", ancho: 10, ascendente: 8, descendente: 2 }),
}));

import { convertImageToJpeg, processPhoto } from "./image-processing";

const base = () => sharp({ create: { width: 600, height: 400, channels: 3, background: "#4477aa" } });
const original = () => subidas.find((s) => s.key.includes("original_"))!;
const vista = () => subidas.find((s) => s.key.includes("preview_"))!;

beforeEach(() => {
  subidas.length = 0;
});

describe("la foto que sube el fotógrafo se guarda sin volver a procesarla", () => {
  it("un JPG queda idéntico, byte por byte", async () => {
    const foto = await base().jpeg({ quality: 88 }).withMetadata({ density: 240 }).toBuffer();
    await processPhoto(foto, "a.jpg", true, "albums/1");
    expect(original().body.equals(foto)).toBe(true);
    expect(original().contentType).toBe("image/jpeg");
  });

  it("un JPG acostado también queda idéntico, y la vista previa sale derecha", async () => {
    const foto = await base().jpeg().withMetadata({ orientation: 6 }).toBuffer();
    await processPhoto(foto, "b.jpg", true, "albums/1");
    expect(original().body.equals(foto)).toBe(true);
    const m = await sharp(vista().body).metadata();
    expect(m.height!).toBeGreaterThan(m.width!);
  });

  it("un PNG se convierte a JPG, porque los laboratorios reciben JPG", async () => {
    await processPhoto(await base().png().toBuffer(), "c.png", true, "albums/1");
    expect((await sharp(original().body).metadata()).format).toBe("jpeg");
  });

  it("un JPG cortado se rechaza y no se guarda nada", async () => {
    const foto = await base().jpeg().toBuffer();
    await expect(processPhoto(foto.subarray(0, 200), "d.jpg", true, "albums/1")).rejects.toThrow();
    expect(subidas).toHaveLength(0);
  });

  it("un JPG para imprimir tampoco se recomprime", async () => {
    const foto = await base().jpeg({ quality: 88 }).toBuffer();
    const r = await convertImageToJpeg(foto, "e.JPEG", 92, 300);
    expect(r.buffer.equals(foto)).toBe(true);
    expect(r.outputName).toBe("e.jpg");
  });

  it("un PNG para imprimir sí se convierte a JPG", async () => {
    const r = await convertImageToJpeg(await base().png().toBuffer(), "f.png", 92, 300);
    expect((await sharp(r.buffer).metadata()).format).toBe("jpeg");
  });
});
