import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AyudaNoEntro } from "./ayuda-no-entro";

const GB = 1024 ** 3;
const html = (causa: "FAT32" | "SIN_LUGAR" | null, totalBytes: number | null) =>
  renderToStaticMarkup(<AyudaNoEntro fallidos={[{ nombre: "uno.mp4", error: "x", causa, totalBytes }]} />);

describe("AyudaNoEntro", () => {
  it("FAT32: explica el límite, y manda a copiar antes de formatear", () => {
    const h = html("FAT32", 6.5 * GB);
    expect(h).toContain("uno.mp4 (6,5 GB)");
    expect(h).toContain("exFAT");
    expect(h.indexOf("copiá ahí todo")).toBeGreaterThan(-1);
    expect(h.indexOf("copiá ahí todo")).toBeLessThan(h.indexOf("Formatear"));
  });
  it("sin lugar con un video chico: dice cuánto liberar y no habla de formatear", () => {
    const h = html("SIN_LUGAR", 1.5 * GB);
    expect(h).toContain("Necesitás unos 3 GB libres");
    expect(h).not.toContain("Formatear");
  });
  it("sin lugar con un video grande o de peso desconocido: también ofrece revisar FAT32", () => {
    expect(html("SIN_LUGAR", 6 * GB)).toContain("dice FAT32");
    expect(html("SIN_LUGAR", null)).toContain("dice FAT32");
  });
  it("otro error: no muestra nada", () => expect(html(null, 6 * GB)).toBe(""));
});
