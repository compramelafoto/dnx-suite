import { describe, expect, it } from "vitest";
import { contenidoDelMensaje, leerPedido } from "./pedido";

describe("leerPedido", () => {
  it("acepta un pedido con historial alternado", () => {
    const r = leerPedido({
      userId: 34,
      history: [{ role: "user", content: "hola" }, { role: "assistant", content: "¡Hola!" }],
      userText: "¿por qué no veo las impresas?",
    });
    expect(r.ok).toBe(true);
  });

  it("rechaza un historial que no alterna o que termina en el fotógrafo", () => {
    expect(leerPedido({ userId: 1, history: [{ role: "assistant", content: "x" }], userText: "a" }).ok).toBe(false);
    expect(leerPedido({ userId: 1, history: [{ role: "user", content: "x" }], userText: "a" }).ok).toBe(false);
  });

  it("rechaza campos de más, sin texto o con imágenes de otro tipo", () => {
    expect(leerPedido({ userId: 1, history: [], userText: "a", extra: 1 }).ok).toBe(false);
    expect(leerPedido({ userId: 1, history: [], userText: "   " }).ok).toBe(false);
    expect(leerPedido({ userId: 1, history: [], userText: "a", imagenes: [{ mime: "image/heic", base64: "AA" }] }).ok).toBe(false);
    expect(leerPedido({ userId: 0, history: [], userText: "a" }).ok).toBe(false);
  });
});

describe("contenidoDelMensaje", () => {
  it("sin imágenes no arma bloques", () => {
    expect(contenidoDelMensaje({ userText: "hola" })).toBeNull();
  });
  it("pone las imágenes antes del texto", () => {
    expect(contenidoDelMensaje({ userText: "mirá", imagenes: [{ mime: "image/png", base64: "QQ" }] })).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/png", data: "QQ" } },
      { type: "text", text: "mirá" },
    ]);
  });
});
