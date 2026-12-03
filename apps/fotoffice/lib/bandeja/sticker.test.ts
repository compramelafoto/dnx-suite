import { describe, expect, it } from "vitest";
import { esSticker } from "./sticker";

describe("esSticker", () => {
  it("reconoce los marcados por el webhook y los viejos por el formato WebP", () => {
    expect(esSticker("IMAGEN", { id: "1", sticker: true })).toBe(true);
    expect(esSticker("IMAGEN", { id: "1", mimeType: "image/webp" })).toBe(true);
  });
  it("una foto común, un documento WebP o un mensaje sin archivo no son stickers", () => {
    expect(esSticker("IMAGEN", { id: "1", mimeType: "image/jpeg" })).toBe(false);
    expect(esSticker("DOCUMENTO", { id: "1", mimeType: "image/webp" })).toBe(false);
    expect(esSticker("IMAGEN", null)).toBe(false);
    expect(esSticker("TEXTO", undefined)).toBe(false);
  });
});
