import { describe, expect, it } from "vitest";
import { etiquetasDeHistoria, extraerInstagram, HANDLES_DNX, proveedoresDesdeRespuestas, RUBROS } from "./proveedores";

const r = (preguntaId: string, valor: string) => ({ preguntaId, etiqueta: preguntaId, seccion: "proveedores", valor });

describe("extraerInstagram", () => {
  it("lee @handle, en minúsculas y sin arroba", () => {
    expect(extraerInstagram("@SalonLosPinos")).toBe("salonlospinos");
    expect(extraerInstagram("Los Pinos - @lospinos.eventos")).toBe("lospinos.eventos");
  });
  it("lee la URL de instagram.com", () => {
    expect(extraerInstagram("https://www.instagram.com/dj.fer/?igsh=abc")).toBe("dj.fer");
  });
  it("una dirección de publicación, reel o historia no es una cuenta", () => {
    expect(extraerInstagram("https://www.instagram.com/p/C1x2y3/")).toBeNull();
    expect(extraerInstagram("instagram.com/reel/abc")).toBeNull();
    expect(extraerInstagram("https://instagram.com/stories/dj.fer/123")).toBeNull();
    expect(extraerInstagram("instagram.com/p/xyz y @dj.fer")).toBe("dj.fer");
  });
  it("saca los puntos del final", () => {
    expect(extraerInstagram("@dj.fer.")).toBe("dj.fer");
  });
  it("no toma como cuenta lo que no lo es", () => {
    expect(extraerInstagram("Salón Los Pinos")).toBeNull();
    expect(extraerInstagram("341 555-1234")).toBeNull();
    expect(extraerInstagram("mail@dominio.com")).toBeNull();
    expect(extraerInstagram("")).toBeNull();
  });
});

describe("proveedoresDesdeRespuestas", () => {
  it("ignora vacíos y preguntas que no son de proveedores", () => {
    const res = proveedoresDesdeRespuestas([r("prov_dj", "   "), r("madre_nombre", "Ana"), r("prov_salon", "Salón Los Pinos")]);
    expect(res).toEqual([{ rubro: "salon", nombre: "Salón Los Pinos", instagram: null }]);
  });
  it("con una cuenta de Instagram la guarda", () => {
    expect(proveedoresDesdeRespuestas([r("prov_dj", "@dj.fer")])).toEqual([{ rubro: "dj", nombre: "@dj.fer", instagram: "dj.fer" }]);
  });
  it("conoce los 12 rubros", () => {
    expect(RUBROS).toHaveLength(12);
  });
});

describe("etiquetasDeHistoria", () => {
  it("pone la otra cuenta de DNX, sin la propia, sin repetidos ni nulos", () => {
    expect(etiquetasDeHistoria("ESTUDIO", [{ instagram: "a" }, { instagram: null }, { instagram: "dnxestudio" }, { instagram: "a" }])).toEqual(["dnxfotografia", "a"]);
    expect(HANDLES_DNX.FOTOGRAFIA).toBe("dnxfotografia");
  });
  it("corta en 20", () => {
    const muchos = Array.from({ length: 25 }, (_, i) => ({ instagram: `p${i}` }));
    expect(etiquetasDeHistoria("FOTOGRAFIA", muchos)).toHaveLength(20);
  });
});
