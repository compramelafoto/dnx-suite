import { describe, expect, it } from "vitest";
import {
  copiasPorHoja, elegirFotos, huellaDeSeleccion, indicaciones, leerPiezas, nombreDeGaleria, nombreSugerido, cantidadDelPedido, textoDeTarjeta,
} from "./reglas";

const h = (n: number) => ({ id: `h${n}`, width: 3000, height: 2000, order: n });
const v = (n: number) => ({ id: `v${n}`, width: 2000, height: 3000, order: n });
const rango = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("elegirFotos", () => {
  it("de 30 horizontales elige 10 distintas, repartidas y en orden, sin importar cómo vengan", () => {
    const piezas = elegirFotos([...rango(30).map(h)].reverse())!;
    const ids = piezas.map((p) => p.fotoId);
    expect(new Set(ids).size).toBe(10);
    expect(ids[0]).toBe("h0");
    expect(ids[9]).toBe("h29");
    expect(ids).toEqual([...ids].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))));
    expect(piezas.every((p) => !p.revisar)).toBe(true);
  });
  it("con horizontales de sobra no usa verticales", () => {
    const ids = elegirFotos([...rango(12).map(h), ...rango(20).map((n) => v(n + 100))])!.map((p) => p.fotoId);
    expect(ids.every((id) => id.startsWith("h"))).toBe(true);
  });
  it("con 8 horizontales completa con 2 verticales marcadas y corridas hacia arriba", () => {
    const piezas = elegirFotos([...rango(8).map(h), v(3), v(20)])!;
    expect(piezas).toHaveLength(10);
    const marcadas = piezas.filter((p) => p.revisar);
    expect(marcadas.map((p) => p.fotoId).sort()).toEqual(["v20", "v3"]);
    expect(marcadas.every((p) => p.encuadre.y === -0.6 && p.encuadre.zoom === 1)).toBe(true);
  });
  it("con menos de 10 no arma nada; una foto sin medidas se usa pero se marca", () => {
    expect(elegirFotos(rango(9).map(h))).toBeNull();
    const piezas = elegirFotos([...rango(9).map(h), { id: "x", width: null, height: null, order: 50 }])!;
    expect(piezas.find((p) => p.fotoId === "x")!.revisar).toBe(true);
  });
});

describe("copias y textos", () => {
  it("calcula las copias por hoja redondeando para arriba", () => {
    expect([60, 65, 10, 1].map(copiasPorHoja)).toEqual([6, 7, 1, 1]);
  });
  it("arma el texto de la tarjeta sin repetir el XV", () => {
    expect(textoDeTarjeta("  Uma ")).toBe("UMA XV");
    expect(textoDeTarjeta("Uma XV")).toBe("UMA XV");
    expect(textoDeTarjeta(" Peñélope  sol ")).toBe("PEÑÉLOPE SOL XV");
    expect(textoDeTarjeta("   ")).toBe("");
  });
  it("las indicaciones dicen las copias de cada hoja y el total", () => {
    const t = indicaciones({ cantidad: 60, entrega: "2027-03-05" });
    expect(t).toContain("30 copias 13x18");
    expect(t).toContain("6 COPIAS DE CADA UNA de las 5 hojas");
    expect(t).toContain("05/03/2027");
    expect(indicaciones({ cantidad: 10, entrega: null })).toContain("1 COPIA DE CADA UNA de las 5 hojas");
  });
});

describe("nombreSugerido", () => {
  const r = (preguntaId: string, seccion: string, valor: unknown) => ({ preguntaId, etiqueta: "x", seccion, valor });
  it("sólo toma el nombre de la sección de la quinceañera", () => {
    expect(nombreSugerido([r("nombre", "Datos de los padres", "Ileana"), r("nombre", "Datos de la quinceañera", " Uma ")])).toBe("Uma");
    expect(nombreSugerido([r("nombre", "Datos de los padres", "Ileana")])).toBeNull();
  });
  it("sin respuestas o con basura es null", () => {
    for (const x of [[], null, "hola", [null], [r("nombre", "Datos de la quinceañera", 5)]]) expect(nombreSugerido(x)).toBeNull();
  });
});

describe("cantidadDelPedido", () => {
  it("toma la del renglón sólo si cuenta tarjetas", () => {
    expect([100, 10, 1, 2, null, 5000, 60.5].map(cantidadDelPedido)).toEqual([100, 10, 60, 60, 60, 60, 60]);
  });
});

describe("nombreDeGaleria", () => {
  it("lo saca sólo cuando el nombre lo dice", () => {
    expect(["Sesión de Uma XV", "XV de Lucre", "Uma Luz XV", "Sesión XV", "Fotos", "XV"].map(nombreDeGaleria)).toEqual(["Uma", "Lucre", "Uma Luz", null, null, null]);
  });
});

describe("huella y piezas guardadas", () => {
  it("la huella no depende del orden y cambia con las fotos", () => {
    expect(huellaDeSeleccion(["b", "a"])).toBe(huellaDeSeleccion(["a", "b"]));
    expect(huellaDeSeleccion(["a"])).not.toBe(huellaDeSeleccion(["a", "b"]));
  });
  it("valida 10 piezas distintas y acota el encuadre", () => {
    const buenas = rango(10).map((n) => ({ fotoId: `f${n}`, encuadre: { zoom: 9, x: -7, y: 0.5 }, revisar: false }));
    expect(leerPiezas(buenas)![0]!.encuadre).toEqual({ zoom: 3, x: -1, y: 0.5 });
    expect(leerPiezas(buenas.slice(1))).toBeNull();
    expect(leerPiezas([...buenas.slice(1), buenas[1]])).toBeNull();
    expect(leerPiezas([...buenas.slice(1), { fotoId: "z", encuadre: { zoom: "1", x: 0, y: 0 } }])).toBeNull();
    expect(leerPiezas("nada")).toBeNull();
  });
});
