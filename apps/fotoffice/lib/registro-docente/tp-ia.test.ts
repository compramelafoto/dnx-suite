import { describe, expect, it } from "vitest";
import {
  MARCA_DUDOSA,
  MAX_BYTES_MATERIAL,
  MAX_BYTES_MATERIALES_TP,
  MAX_MATERIALES_TP,
  MAX_PAGINAS_MATERIALES,
  TOPE_COSTO_AUTOMATICO_USD,
  consignasConFallaComun,
  detenidaPorTope,
  megas,
  textoTopesMaterial,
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

describe("detenidaPorTope", () => {
  it("el tope es de US$ 0,50 por entrega", () => {
    expect(TOPE_COSTO_AUTOMATICO_USD).toBe(0.5);
  });

  it("se detiene al llegar al tope, salvo que la haya pedido la docente", () => {
    expect(detenidaPorTope(0.49, false)).toBe(false);
    expect(detenidaPorTope(0.5, false)).toBe(true);
    expect(detenidaPorTope(2, false)).toBe(true);
    expect(detenidaPorTope(2, true)).toBe(false);
    expect(detenidaPorTope(null, false)).toBe(false);
  });
});

describe("textos de los topes del material", () => {
  it("megas redondea a MB enteros", () => {
    expect(megas(15 * 1024 * 1024)).toBe(15);
    expect(megas(14 * 1024 * 1024)).toBe(14);
  });

  it("la ayuda sale de las constantes: archivos, páginas, MB por archivo y MB en total", () => {
    expect(textoTopesMaterial()).toBe(
      `Hasta ${MAX_MATERIALES_TP} archivos y ${MAX_PAGINAS_MATERIALES} páginas en total. Cada archivo puede pesar hasta ${megas(MAX_BYTES_MATERIAL)} MB y todo junto, hasta ${megas(MAX_BYTES_MATERIALES_TP)} MB.`,
    );
    expect(textoTopesMaterial()).toContain("14 MB");
  });
});
