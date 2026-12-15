import { describe, expect, it } from "vitest";
import {
  MARCA_DUDOSA,
  consignasConFallaComun,
  leerDecisiones,
  resolverCriterios,
  turnoVencido,
  type EstadoConsigna,
} from "./tp-ia";

describe("resolverCriterios", () => {
  it("sin nada devuelve los valores por defecto", () => {
    expect(resolverCriterios({}, {})).toEqual({
      ortografiaBaja: false,
      exigeVocabulario: true,
      cuentaPresentacion: false,
      parcialConPuntaje: true,
      fuentesExternas: false,
    });
  });

  it("el TP pisa a la docente, ignora claves desconocidas y valores que no son booleanos", () => {
    const r = resolverCriterios(
      { ortografiaBaja: true },
      { ortografiaBaja: false, otra: true, exigeVocabulario: "si" },
    );
    expect(r.ortografiaBaja).toBe(false);
    expect(r.exigeVocabulario).toBe(true);
    expect("otra" in r).toBe(false);
  });

  it("la docente pisa al sistema", () => {
    expect(resolverCriterios({ cuentaPresentacion: true }, null).cuentaPresentacion).toBe(true);
  });
});

describe("consignasConFallaComun", () => {
  const p = (c3: EstadoConsigna): Record<string, EstadoConsigna> => ({ c1: "BIEN", c3 });

  it("marca la consigna donde falla la mayoría con al menos 5 propuestas", () => {
    expect(consignasConFallaComun([p("MAL"), p("MAL"), p("MAL"), p("MAL"), p("BIEN")])).toEqual(["c3"]);
  });

  it("con menos de 5 propuestas no marca nada", () => {
    expect(consignasConFallaComun([p("MAL"), p("MAL"), p("MAL"), p("MAL")])).toEqual([]);
  });

  it("las INCOMPLETA no cuentan como MAL", () => {
    const props: Record<string, EstadoConsigna>[] = [
      { c1: "MAL" },
      { c1: "MAL" },
      { c1: "MAL" },
      { c1: "INCOMPLETA" },
      { c1: "INCOMPLETA" },
    ];
    expect(consignasConFallaComun(props)).toEqual([]);
  });
});

describe("leerDecisiones", () => {
  it("se queda sólo con las decisiones válidas", () => {
    expect(leerDecisiones({ a: "SUMA", b: "OTRA", c: 3 })).toEqual({ a: "SUMA" });
    expect(leerDecisiones(null)).toEqual({});
  });
});

describe("turnoVencido", () => {
  const ahora = new Date("2027-03-26T12:00:00Z");
  it("sin inicio está vencido", () => expect(turnoVencido(null, ahora)).toBe(true));
  it("hace 5 minutos no", () => expect(turnoVencido(new Date(ahora.getTime() - 5 * 60_000), ahora)).toBe(false));
  it("hace 7 minutos sí", () => expect(turnoVencido(new Date(ahora.getTime() - 7 * 60_000), ahora)).toBe(true));
});

describe("MARCA_DUDOSA", () => {
  it("encuentra la palabra dudosa", () => {
    expect("La [[Constitucion?]] de 1949".match(MARCA_DUDOSA)).toHaveLength(1);
  });
});
