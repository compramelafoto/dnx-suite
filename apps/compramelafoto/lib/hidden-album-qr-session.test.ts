import { describe, expect, it } from "vitest";
import {
  buildQrUrl,
  canClaimQrGrant,
  generateQrSessionId,
  HIDDEN_ALBUM_QR_SESSION_TTL_MS,
  normalizeQrSessionId,
} from "./hidden-album-qr-session";

describe("código del QR de la computadora", () => {
  it("genera códigos largos, al azar y válidos", () => {
    const a = generateQrSessionId();
    const b = generateQrSessionId();
    expect(a).not.toBe(b);
    expect(a).toHaveLength(32);
    expect(normalizeQrSessionId(a)).toBe(a);
  });

  it("rechaza códigos cortos, con caracteres raros o que no son texto", () => {
    expect(normalizeQrSessionId("abc")).toBeNull();
    expect(normalizeQrSessionId("a".repeat(31))).toBeNull();
    expect(normalizeQrSessionId("a".repeat(65))).toBeNull();
    expect(normalizeQrSessionId("x".repeat(31) + "'")).toBeNull();
    expect(normalizeQrSessionId(null)).toBeNull();
    expect(normalizeQrSessionId(123)).toBeNull();
  });

  it("agrega el código a la URL sin perder lo que ya tenía", () => {
    const url = buildQrUrl("https://compramelafoto.com/a/12?fotos=1#x", "Z".repeat(32));
    const u = new URL(url);
    expect(u.searchParams.get("fotos")).toBe("1");
    expect(u.searchParams.get("qr")).toBe("Z".repeat(32));
  });
});

describe("canClaimQrGrant", () => {
  const now = new Date("2026-12-12T15:00:00Z");
  const reciente = { createdAt: new Date(now.getTime() - 60_000), result: "MATCH_FOUND" };
  const vigente = { expiresAt: new Date(now.getTime() + 10 * 60_000), isRevoked: false };

  it("entrega el permiso si el celular te reconoció hace poco", () => {
    expect(canClaimQrGrant(reciente, vigente, now)).toBe(true);
  });

  it("no entrega nada si no hubo coincidencias", () => {
    expect(canClaimQrGrant({ ...reciente, result: "NO_MATCH" }, vigente, now)).toBe(false);
  });

  it("no entrega nada si el QR ya venció", () => {
    const viejo = { ...reciente, createdAt: new Date(now.getTime() - HIDDEN_ALBUM_QR_SESSION_TTL_MS - 1) };
    expect(canClaimQrGrant(viejo, vigente, now)).toBe(false);
  });

  it("no entrega permisos revocados ni vencidos", () => {
    expect(canClaimQrGrant(reciente, { ...vigente, isRevoked: true }, now)).toBe(false);
    expect(canClaimQrGrant(reciente, { ...vigente, expiresAt: new Date(now.getTime() - 1) }, now)).toBe(false);
    expect(canClaimQrGrant(null, vigente, now)).toBe(false);
    expect(canClaimQrGrant(reciente, null, now)).toBe(false);
  });
});
