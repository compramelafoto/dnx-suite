import { describe, expect, it, vi } from "vitest";

vi.mock("@repo/db", () => ({ prisma: {} }));

import { MAX_RESPUESTA, armarRespuesta } from "./respuestas";
import { esDaniel } from "./bandeja";

describe("respuesta de Belén", () => {
  it("con sólo el botón, queda sin texto", () => {
    const r = armarRespuesta({ frase: " Mi leona… ", picante: true, boton: "Grrr… ¡yo también te amo! 🦁" });
    expect(r).toEqual({ ok: true, datos: { frase: "Mi leona…", picante: true, boton: "Grrr… ¡yo también te amo! 🦁", texto: null } });
  });

  it("guarda lo que escribió, sin espacios de más; si escribe sólo espacios, nada", () => {
    const r = armarRespuesta({ frase: "Te amo", boton: "Te escribió ✍️", texto: "  vení ya  " });
    expect(r.ok && r.datos.texto).toBe("vení ya");
    const vacio = armarRespuesta({ frase: "Te amo", boton: "x", texto: "   " });
    expect(vacio.ok && vacio.datos.texto).toBeNull();
  });

  it("picante sólo si viene true", () => {
    const r = armarRespuesta({ frase: "Te amo", boton: "x", picante: "true" });
    expect(r.ok && r.datos.picante).toBe(false);
  });

  it("rechaza lo que falta o es demasiado largo", () => {
    expect(armarRespuesta(null).ok).toBe(false);
    expect(armarRespuesta({ frase: "", boton: "x" }).ok).toBe(false);
    expect(armarRespuesta({ frase: "Te amo" }).ok).toBe(false);
    expect(armarRespuesta({ frase: "Te amo", boton: "x", texto: "a".repeat(MAX_RESPUESTA + 1) }).ok).toBe(false);
    expect(armarRespuesta({ frase: "x".repeat(501), boton: "x" }).ok).toBe(false);
  });

  it("la bandeja es sólo de Daniel", () => {
    expect(esDaniel(" Cuart.Daniel@gmail.com ")).toBe(true);
    expect(esDaniel("dnxfotografia@gmail.com")).toBe(false);
    expect(esDaniel("belenfister@gmail.com")).toBe(false);
    expect(esDaniel("otro@gmail.com")).toBe(false);
    expect(esDaniel(null)).toBe(false);
  });
});
