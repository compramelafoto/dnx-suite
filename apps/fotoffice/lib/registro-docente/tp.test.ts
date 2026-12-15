import { describe, expect, it } from "vitest";
import {
  ALFABETO_CODIGO_TP,
  carpetaDeEntrega,
  claveDeFoto,
  esClaveDeEntrega,
  esTarde,
  generarCodigoTp,
  leerPuntaje,
  notaPonderada,
  puedeEditarEntrega,
  repartirPesos,
  validarPesos,
} from "./tp";

describe("repartirPesos", () => {
  it("reparte sumando 100 y el resto va a las primeras", () => {
    expect(repartirPesos(3)).toEqual([34, 33, 33]);
    expect(repartirPesos(4)).toEqual([25, 25, 25, 25]);
    expect(repartirPesos(0)).toEqual([]);
  });
});

describe("validarPesos", () => {
  it("acepta pesos enteros que suman 100", () => {
    expect(validarPesos([40, 30, 30])).toEqual({ ok: true });
  });
  it("rechaza lo que no suma 100, no es entero, es cero o está vacío", () => {
    const r = validarPesos([50, 40]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("suman 90 %");
    expect(validarPesos([50.5, 49.5]).ok).toBe(false);
    expect(validarPesos([0, 100]).ok).toBe(false);
    expect(validarPesos([]).ok).toBe(false);
  });
});

describe("notaPonderada", () => {
  it("pondera por peso", () => {
    expect(
      notaPonderada([
        { peso: 40, puntaje: 10 },
        { peso: 30, puntaje: 5 },
        { peso: 30, puntaje: 7 },
      ]),
    ).toBe(7.6);
  });
  it("da null si falta algún puntaje", () => {
    expect(
      notaPonderada([
        { peso: 50, puntaje: 10 },
        { peso: 50, puntaje: null },
      ]),
    ).toBeNull();
  });
});

describe("leerPuntaje", () => {
  it("lee con coma decimal", () => {
    expect(leerPuntaje("7,5")).toEqual({ ok: true, valor: 7.5 });
  });
  it("vacío es null", () => {
    expect(leerPuntaje("")).toEqual({ ok: true, valor: null });
  });
  it("rechaza fuera de rango o con más de un decimal", () => {
    expect(leerPuntaje("11").ok).toBe(false);
    expect(leerPuntaje("7.55").ok).toBe(false);
    expect(leerPuntaje("-1").ok).toBe(false);
  });
});

describe("esTarde", () => {
  const hasta = new Date("2027-04-10T00:00:00.000Z");
  it("hasta las 23:59 de Argentina no es tarde", () => {
    expect(esTarde(new Date("2027-04-11T02:30:00Z"), hasta)).toBe(false);
  });
  it("pasada la medianoche argentina sí", () => {
    expect(esTarde(new Date("2027-04-11T03:10:00Z"), hasta)).toBe(true);
  });
  it("sin fecha límite nunca es tarde", () => {
    expect(esTarde(new Date("2030-01-01T00:00:00Z"), null)).toBe(false);
  });
});

describe("códigos y claves", () => {
  it("generarCodigoTp da 8 caracteres del alfabeto", () => {
    const c = generarCodigoTp();
    expect(c).toHaveLength(8);
    for (const ch of c) expect(ALFABETO_CODIGO_TP).toContain(ch);
  });
  it("esClaveDeEntrega acepta la propia y rechaza lo ajeno", () => {
    const k = claveDeFoto("tp1", "e1", "f1", "image/jpeg");
    expect(k.startsWith(carpetaDeEntrega("tp1", "e1"))).toBe(true);
    expect(esClaveDeEntrega(k, "tp1", "e1")).toBe(true);
    expect(esClaveDeEntrega(k, "tp1", "e2")).toBe(false);
    expect(esClaveDeEntrega(`${carpetaDeEntrega("tp1", "e1")}/../x.jpg`, "tp1", "e1")).toBe(false);
    expect(esClaveDeEntrega(`otro/tp1/e1/f1.jpg`, "tp1", "e1")).toBe(false);
    expect(esClaveDeEntrega(`${carpetaDeEntrega("tp1", "e1")}/f1.exe`, "tp1", "e1")).toBe(false);
  });
});

describe("puedeEditarEntrega", () => {
  it("según estado y cierre", () => {
    expect(puedeEditarEntrega({ estado: "BORRADOR", tpCerrado: false })).toBe(true);
    expect(puedeEditarEntrega({ estado: "ENTREGADA", tpCerrado: false })).toBe(true);
    expect(puedeEditarEntrega({ estado: "APROBADA", tpCerrado: false })).toBe(false);
    expect(puedeEditarEntrega({ estado: "ENTREGADA", tpCerrado: true })).toBe(false);
  });
});
