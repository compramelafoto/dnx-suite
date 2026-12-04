import { describe, expect, it } from "vitest";
import { claveDeArchivo, claveDelIndice, leerIndice, tipoDeArchivo } from "./catalogo";

describe("capacitaciones · catálogo", () => {
  it("arma las claves dentro de la carpeta del espacio", () => {
    expect(claveDelIndice("ws1")).toBe("capacitaciones/ws1/indice.json");
    expect(claveDeArchivo("ws1", "ventas", [])).toBe("capacitaciones/ws1/ventas/index.html");
    expect(claveDeArchivo("ws1", "ventas", ["audio", "v01.mp3"])).toBe("capacitaciones/ws1/ventas/audio/v01.mp3");
  });

  it("rechaza rutas que salen de la carpeta o tienen forma rara", () => {
    expect(claveDeArchivo("ws1", "ventas", [".."])).toBeNull();
    expect(claveDeArchivo("ws1", "ventas", ["audio", "..", "x"])).toBeNull();
    expect(claveDeArchivo("ws1", "ventas", ["a..b"])).toBeNull();
    expect(claveDeArchivo("ws1", "ventas", ["audio/v01.mp3"])).toBeNull();
    expect(claveDeArchivo("ws1", "../otro", [])).toBeNull();
    expect(claveDeArchivo("ws1", "Ventas", [])).toBeNull();
    expect(claveDeArchivo("ws1", "v", ["a", "b", "c", "d", "e"])).toBeNull();
  });

  it("lee el índice y descarta lo que no sirve", () => {
    const txt = JSON.stringify([
      { slug: "del-info-a-la-sena", titulo: " Del info a la seña ", descripcion: "Curso", actualizado: "2026-12-02" },
      { slug: "del-info-a-la-sena", titulo: "Repetido" },
      { slug: "MAL", titulo: "x" },
      { slug: "sin-titulo" },
      "basura",
      { slug: "otro", titulo: "Otro", actualizado: "ayer" },
    ]);
    expect(leerIndice(txt)).toEqual([
      { slug: "del-info-a-la-sena", titulo: "Del info a la seña", descripcion: "Curso", actualizado: "2026-12-02" },
      { slug: "otro", titulo: "Otro", descripcion: "", actualizado: null },
    ]);
    expect(leerIndice(null)).toEqual([]);
    expect(leerIndice("{no es json")).toEqual([]);
    expect(leerIndice("{}")).toEqual([]);
  });

  it("conoce el tipo de los archivos que usa una página de estudio", () => {
    expect(tipoDeArchivo("a/index.html")).toBe("text/html; charset=utf-8");
    expect(tipoDeArchivo("a/audio/v01.MP3")).toBe("audio/mpeg");
    expect(tipoDeArchivo("a/raro.xyz")).toBe("application/octet-stream");
  });
});
