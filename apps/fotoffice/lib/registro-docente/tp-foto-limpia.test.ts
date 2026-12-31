import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { datosTomaDesdeExif, injertarExif, leerExif } from "./exif";

vi.mock("server-only", () => ({}));

const { limpiarFoto } = await import("./tp-foto-limpia");

function foto(nombre: string): Uint8Array {
  return new Uint8Array(readFileSync(path.join(__dirname, "__fixtures__", nombre)));
}

/** ¿Aparece la secuencia de bytes? */
function contiene(bytes: Uint8Array, aguja: string | number[]): boolean {
  const a = typeof aguja === "string" ? Array.from(Buffer.from(aguja, "latin1")) : aguja;
  outer: for (let i = 0; i + a.length <= bytes.length; i++) {
    for (let j = 0; j < a.length; j++) if (bytes[i + j] !== a[j]) continue outer;
    return true;
  }
  return false;
}

/** Marca del IFD GPS (tag 0x8825) tal como está escrita en camara.jpg (little endian). */
const MARCA_GPS = [0x25, 0x88];

describe("limpiarFoto", () => {
  it("devuelve los datos de toma y deja un archivo sin metadatos ni GPS ni series", async () => {
    const original = foto("camara.jpg");
    // Sanidad: el original sí trae lo que no tiene que quedar.
    expect(contiene(original, "Fulano")).toBe(true);
    expect(contiene(original, "456")).toBe(true);
    expect(contiene(original, MARCA_GPS)).toBe(true);

    const r = await limpiarFoto(original, "image/jpeg");
    expect(r.datosToma).toEqual(datosTomaDesdeExif(leerExif(original)));
    expect(r.datosToma).not.toBeNull();
    expect(leerExif(r.bytes)).toBeNull();
    expect(contiene(r.bytes, "Fulano")).toBe(false);
    expect(contiene(r.bytes, "456")).toBe(false);
    expect(contiene(r.bytes, MARCA_GPS)).toBe(false);

    const antes = await sharp(original).metadata();
    const despues = await sharp(r.bytes).metadata();
    expect(despues.width).toBe(antes.width);
    expect(despues.height).toBe(antes.height);
    expect(despues.format).toBe("jpeg");
  });

  it("una foto que el navegador achicó con el EXIF injertado también sale limpia (privacidad)", async () => {
    const achicada = injertarExif(foto("camara.jpg"), foto("sin-exif.jpg"));
    // El injerto copia el APP1 entero: acá todavía están los datos sensibles.
    expect(contiene(achicada, "Fulano")).toBe(true);
    expect(leerExif(achicada)).not.toBeNull();

    const r = await limpiarFoto(achicada, "image/jpeg");
    expect(r.datosToma).not.toBeNull();
    expect(contiene(r.bytes, "Fulano")).toBe(false);
    expect(contiene(r.bytes, "123")).toBe(false);
    expect(contiene(r.bytes, "456")).toBe(false);
    expect(leerExif(r.bytes)).toBeNull();
  });

  it("una foto sin EXIF devuelve datosToma null", async () => {
    const r = await limpiarFoto(foto("sin-exif.jpg"), "image/jpeg");
    expect(r.datosToma).toBeNull();
    expect(leerExif(r.bytes)).toBeNull();
  });

  it("mantiene el formato PNG y WebP", async () => {
    const png = await limpiarFoto(foto("exif.png"), "image/png");
    expect((await sharp(png.bytes).metadata()).format).toBe("png");
    const webp = await limpiarFoto(foto("exif.webp"), "image/webp");
    expect((await sharp(webp.bytes).metadata()).format).toBe("webp");
  });

  it("si el archivo no es una imagen, lanza", async () => {
    await expect(limpiarFoto(new Uint8Array([1, 2, 3, 4]), "image/jpeg")).rejects.toThrow();
  });
});
