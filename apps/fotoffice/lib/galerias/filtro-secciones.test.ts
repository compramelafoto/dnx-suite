import { describe, expect, it } from "vitest";
import { bloquesDeRelato, fotosDeSeccion, gruposDeRelato, seccionesConFotos } from "./filtro-secciones";

const f = (id: string, seccionId: string | null) => ({ id, seccionId });
const fotos = [f("a", "s1"), f("b", null), f("c", "s2"), f("d", "s1"), f("e", "s9")];
const secciones = [
  { id: "s1", nombre: "Ceremonia", texto: "El sí" },
  { id: "s2", nombre: "Fiesta", texto: null },
  { id: "s3", nombre: "Vacía", texto: null },
];

describe("fotosDeSeccion", () => {
  it("con null devuelve todas, en el orden original (una copia)", () => {
    const r = fotosDeSeccion(fotos, null);
    expect(r.map((x) => x.id)).toEqual(["a", "b", "c", "d", "e"]);
    expect(r).not.toBe(fotos);
  });
  it("con una sección devuelve sólo las suyas, en orden", () => {
    expect(fotosDeSeccion(fotos, "s1").map((x) => x.id)).toEqual(["a", "d"]);
    expect(fotosDeSeccion(fotos, "nada")).toEqual([]);
  });
});

describe("bloquesDeRelato", () => {
  it("una grande con dos apiladas, después una ancha, y lo que sobra", () => {
    expect(bloquesDeRelato(["a", "b", "c", "d", "e"])).toEqual([
      { tipo: "trio", ids: ["a", "b", "c"] },
      { tipo: "ancha", id: "d" },
      { tipo: "resto", ids: ["e"] },
    ]);
  });
  it("sin fotos no hay bloques", () => {
    expect(bloquesDeRelato([])).toEqual([]);
  });
  it("el patrón se repite y no deja restos vacíos", () => {
    expect(bloquesDeRelato(["1", "2", "3", "4", "5", "6", "7", "8"])).toEqual([
      { tipo: "trio", ids: ["1", "2", "3"] },
      { tipo: "ancha", id: "4" },
      { tipo: "trio", ids: ["5", "6", "7"] },
      { tipo: "ancha", id: "8" },
    ]);
    expect(bloquesDeRelato(["1", "2", "3"])).toEqual([{ tipo: "trio", ids: ["1", "2", "3"] }]);
    expect(bloquesDeRelato(["1", "2"])).toEqual([{ tipo: "resto", ids: ["1", "2"] }]);
  });
});

describe("seccionesConFotos", () => {
  it("deja sólo las secciones con alguna foto, en su orden", () => {
    expect(seccionesConFotos(secciones, fotos).map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(seccionesConFotos(secciones, [])).toEqual([]);
  });
});

describe("gruposDeRelato", () => {
  it("una sección por grupo, en el orden de las secciones; las sueltas (o de secciones que no están) al final, sin título", () => {
    const g = gruposDeRelato(fotos, secciones);
    expect(g.map((x) => [x.seccion?.id ?? null, x.fotos.map((y) => y.id)])).toEqual([
      ["s1", ["a", "d"]],
      ["s2", ["c"]],
      [null, ["b", "e"]],
    ]);
  });
  it("sin secciones, un solo grupo sin título; sin fotos, ninguno", () => {
    expect(gruposDeRelato(fotos, []).map((x) => [x.seccion, x.fotos.length])).toEqual([[null, 5]]);
    expect(gruposDeRelato([], secciones)).toEqual([]);
  });
});
