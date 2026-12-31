import { describe, expect, it } from "vitest";
import { generateFacePhotosToken, verifyFacePhotosToken } from "./face-photos-token";

describe("token del enlace del correo", () => {
  it("se verifica y devuelve interesado y álbum", () => {
    expect(verifyFacePhotosToken(generateFacePhotosToken(7, 1806))).toEqual({ interestId: 7, albumId: 1806 });
  });
  it("vence a los 30 días", () => {
    const t = generateFacePhotosToken(7, 1806, Date.UTC(2027, 0, 1));
    expect(verifyFacePhotosToken(t, Date.UTC(2027, 1, 1))).toBeNull();
  });
  it("rechaza un token alterado", () => {
    const raw = Buffer.from(generateFacePhotosToken(7, 1806), "base64url").toString().replace("fotos:7:", "fotos:8:");
    expect(verifyFacePhotosToken(Buffer.from(raw).toString("base64url"))).toBeNull();
  });
});
