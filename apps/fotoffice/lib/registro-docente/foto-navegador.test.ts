import { describe, expect, it } from "vitest";
import { MAX_BYTES_FOTO } from "./tp";
import { esRawOHeic, hayQueAchicar } from "./foto-navegador";

describe("esRawOHeic", () => {
  it("reconoce los RAW por la extensión, sin importar mayúsculas", () => {
    for (const n of ["DSC_1.NEF", "a.cr2", "a.CR3", "a.arw", "a.raf", "a.orf", "a.rw2", "a.dng"]) {
      expect(esRawOHeic(n, ""), n).toBe(true);
    }
  });
  it("reconoce HEIC y HEIF por extensión o por tipo", () => {
    expect(esRawOHeic("IMG_1.HEIC", "")).toBe(true);
    expect(esRawOHeic("IMG_1.heif", "")).toBe(true);
    expect(esRawOHeic("sin-extension", "image/heic")).toBe(true);
    expect(esRawOHeic("sin-extension", "image/heif")).toBe(true);
  });
  it("no toma por RAW una foto común ni un nombre con la extensión en el medio", () => {
    expect(esRawOHeic("a.jpg", "image/jpeg")).toBe(false);
    expect(esRawOHeic("a.png", "image/png")).toBe(false);
    expect(esRawOHeic("a.nef.jpg", "image/jpeg")).toBe(false);
    expect(esRawOHeic("nef", "")).toBe(false);
  });
});

describe("hayQueAchicar", () => {
  it("achica sólo lo que pasa del máximo", () => {
    expect(hayQueAchicar(8 * 1024 * 1024 + 1)).toBe(true);
    expect(hayQueAchicar(MAX_BYTES_FOTO)).toBe(false);
    expect(hayQueAchicar(4 * 1024 * 1024)).toBe(false);
  });
});
