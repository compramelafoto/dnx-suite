import { describe, expect, it } from "vitest";
import { claveCoincide, cookieCoincide, nombreCookieClave, normalizarClave, valorCookieClave } from "./clave-acceso";

describe("clave de acceso de las galerías", () => {
  it("vacía o ausente = sin clave", () => {
    expect(normalizarClave(null)).toEqual({ ok: true, clave: null });
    expect(normalizarClave(undefined)).toEqual({ ok: true, clave: null });
    expect(normalizarClave("   ")).toEqual({ ok: true, clave: null });
  });

  it("acepta entre 4 y 32 caracteres sin espacios, recortando los bordes", () => {
    expect(normalizarClave(" 123456 ")).toEqual({ ok: true, clave: "123456" });
    expect(normalizarClave("123")).toEqual({ ok: false });
    expect(normalizarClave("x".repeat(33))).toEqual({ ok: false });
    expect(normalizarClave("12 34")).toEqual({ ok: false });
    expect(normalizarClave(123456)).toEqual({ ok: false });
  });

  it("compara lo que escribe el cliente ignorando espacios en los bordes", () => {
    expect(claveCoincide("123456", "123456")).toBe(true);
    expect(claveCoincide(" 123456 ", "123456")).toBe(true);
    expect(claveCoincide("1234567", "123456")).toBe(false);
    expect(claveCoincide(123456, "123456")).toBe(false);
    expect(claveCoincide("x".repeat(500), "123456")).toBe(false);
  });

  it("la marca del navegador sirve sólo para esa organización y esa clave", () => {
    const v = valorCookieClave("ws1", "123456");
    expect(cookieCoincide(v, "ws1", "123456")).toBe(true);
    expect(cookieCoincide(v, "ws2", "123456")).toBe(false);
    expect(cookieCoincide(v, "ws1", "654321")).toBe(false);
    expect(cookieCoincide(undefined, "ws1", "123456")).toBe(false);
    expect(cookieCoincide("basura", "ws1", "123456")).toBe(false);
  });

  it("el nombre de la marca lleva sólo caracteres seguros", () => {
    expect(nombreCookieClave("cmv5z6qx")).toBe("fo_galeria_clave_cmv5z6qx");
    expect(nombreCookieClave("a;b=c")).toBe("fo_galeria_clave_abc");
  });
});
