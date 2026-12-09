import { describe, expect, it } from "vitest";
import { agruparPorCategoria, claveDeArchivo, claveDelIndice, etiquetasUsadas, leerIndice, tieneEtiqueta, tipoDeArchivo, type Material } from "./catalogo";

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
      { slug: "del-info-a-la-sena", titulo: "Del info a la seña", descripcion: "Curso", actualizado: "2026-12-02", categoria: null, etiquetas: [] },
      { slug: "otro", titulo: "Otro", descripcion: "", actualizado: null, categoria: null, etiquetas: [] },
    ]);
    expect(leerIndice(null)).toEqual([]);
    expect(leerIndice("{no es json")).toEqual([]);
    expect(leerIndice("{}")).toEqual([]);
  });

  it("lee categoría y etiquetas, limpiando repetidas y basura", () => {
    const txt = JSON.stringify([
      { slug: "a", titulo: "A", categoria: "  Ventas y clientes ", etiquetas: ["WhatsApp", "whatsapp", 3, "", " Caja "] },
      { slug: "b", titulo: "B", categoria: 5, etiquetas: "Caja" },
    ]);
    const [a, b] = leerIndice(txt);
    expect(a.categoria).toBe("Ventas y clientes");
    expect(a.etiquetas).toEqual(["WhatsApp", "Caja"]);
    expect(b.categoria).toBeNull();
    expect(b.etiquetas).toEqual([]);
  });

  it("agrupa por categoría en el orden fijo y deja lo suelto al final", () => {
    const m = (slug: string, categoria: string | null, etiquetas: string[] = []): Material => ({ slug, titulo: slug, descripcion: "", actualizado: null, categoria, etiquetas });
    const grupos = agruparPorCategoria([
      m("sin", null),
      m("adm", "Gestión del local"),
      m("ven1", "Ventas y clientes", ["Caja"]),
      m("rara", "Zeta"),
      m("ind", "Primeros pasos"),
      m("ven2", "Ventas y clientes", ["caja", "WhatsApp"]),
    ]);
    expect(grupos.map((g) => g.categoria)).toEqual(["Primeros pasos", "Ventas y clientes", "Gestión del local", "Zeta", "Otros"]);
    expect(grupos[1].materiales.map((x) => x.slug)).toEqual(["ven1", "ven2"]);
    expect(etiquetasUsadas(grupos.flatMap((g) => g.materiales))).toEqual(["Caja", "WhatsApp"]);
    expect(tieneEtiqueta(m("x", null, ["WhatsApp"]), "whatsapp")).toBe(true);
  });

  it("conoce el tipo de los archivos que usa una página de estudio", () => {
    expect(tipoDeArchivo("a/index.html")).toBe("text/html; charset=utf-8");
    expect(tipoDeArchivo("a/audio/v01.MP3")).toBe("audio/mpeg");
    expect(tipoDeArchivo("a/raro.xyz")).toBe("application/octet-stream");
  });
});
