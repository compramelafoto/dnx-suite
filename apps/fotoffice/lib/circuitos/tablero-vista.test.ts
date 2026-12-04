import { describe, expect, it } from "vitest";
import { clasePuntoDeEtapa, hrefDelTablero, iniciales, leerPanelDelTablero, porcentajeDe, resumenDeColumnas } from "./tablero-vista";

describe("clasePuntoDeEtapa", () => {
  it("da el color de la etapa y gris si no lo conoce", () => {
    expect(clasePuntoDeEtapa("verde")).toBe("bg-emerald-500");
    expect(clasePuntoDeEtapa("fucsia")).toBe("bg-slate-400");
    expect(clasePuntoDeEtapa("")).toBe("bg-slate-400");
  });
});

describe("iniciales", () => {
  it("toma la primera y la última palabra", () => {
    expect(iniciales("Daniel Cuart")).toBe("DC");
    expect(iniciales("maría josé de la torre")).toBe("MT");
    expect(iniciales("Belén")).toBe("B");
  });
  it("de un correo, sólo la primera letra", () => {
    expect(iniciales("ana.lopez@gmail.com")).toBe("A");
  });
  it("sin nombre, un signo de pregunta", () => {
    expect(iniciales("   ")).toBe("?");
  });
});

describe("resumenDeColumnas", () => {
  it("suma cantidad y valor de todas las columnas", () => {
    expect(resumenDeColumnas([{ total: 3, valorTotal: 1000 }, { total: 0, valorTotal: 0 }, { total: 2, valorTotal: 500 }])).toEqual({ total: 5, valor: 1500 });
    expect(resumenDeColumnas([])).toEqual({ total: 0, valor: 0 });
  });
});

describe("porcentajeDe", () => {
  it("redondea y no pasa de 100", () => {
    expect(porcentajeDe(1, 3)).toBe(33);
    expect(porcentajeDe(5, 5)).toBe(100);
    expect(porcentajeDe(0, 5)).toBe(0);
    expect(porcentajeDe(3, 0)).toBe(0);
  });
});

describe("hrefDelTablero (panel lateral)", () => {
  const sinFiltros = { circuito: null, responsable: null, soloVencidas: false };
  it("sin filtros ni panel es la ruta sola", () => {
    expect(hrefDelTablero("/consultas", sinFiltros)).toBe("/consultas");
  });
  it("conserva los filtros y agrega ver al final", () => {
    expect(hrefDelTablero("/consultas", { circuito: "c1", responsable: 7, soloVencidas: true }, "abc")).toBe(
      "/consultas?circuito=c1&responsable=7&vencidas=si&ver=abc",
    );
  });
  it("sirve para Proyectos", () => {
    expect(hrefDelTablero("/proyectos", { ...sinFiltros, circuito: "f1" }, "p9")).toBe("/proyectos?circuito=f1&ver=p9");
  });
  it("codifica los valores", () => {
    expect(hrefDelTablero("/consultas", { ...sinFiltros, circuito: "a b" }, "x&y")).toBe("/consultas?circuito=a+b&ver=x%26y");
  });
});

describe("leerPanelDelTablero", () => {
  it("devuelve el id si tiene forma válida", () => {
    expect(leerPanelDelTablero("cmabc_12-3")).toBe("cmabc_12-3");
    expect(leerPanelDelTablero(["id1", "id2"])).toBe("id1");
  });
  it("ignora lo que falta o no tiene forma válida", () => {
    expect(leerPanelDelTablero(undefined)).toBeNull();
    expect(leerPanelDelTablero("")).toBeNull();
    expect(leerPanelDelTablero("a/b")).toBeNull();
    expect(leerPanelDelTablero("consulta:abc")).toBeNull();
    expect(leerPanelDelTablero("x".repeat(65))).toBeNull();
  });
});
