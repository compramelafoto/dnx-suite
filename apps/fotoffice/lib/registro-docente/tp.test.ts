import { describe, expect, it } from "vitest";
import {
  ALFABETO_CODIGO_TP,
  PREFIJO_SUBIDAS_TP_FOTOGRAFIA,
  carpetaDeEntrega,
  claveDeFoto,
  claveDeMaterial,
  claveDeSubidaFoto,
  esClaveDeEntrega,
  esClaveDeFotoTp,
  esClaveDeMaterial,
  esClaveDeSubidaEntrega,
  esClaveDeSubidaFotoTp,
  esTarde,
  generarCodigoTp,
  leerPuntaje,
  leerTipoTp,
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

describe("claves de material", () => {
  it("esClaveDeMaterial acepta la propia y rechaza lo ajeno", () => {
    const k = claveDeMaterial("tp1", "m1", "application/pdf");
    expect(k).toBe("registro-docente/tp/tp1/material/m1.pdf");
    expect(esClaveDeMaterial(k, "tp1")).toBe(true);
    expect(esClaveDeMaterial(claveDeMaterial("tp1", "m1", "image/png"), "tp1")).toBe(true);
    expect(esClaveDeMaterial(k, "tp2")).toBe(false);
    expect(esClaveDeMaterial(claveDeFoto("tp1", "e1", "f1", "image/jpeg"), "tp1")).toBe(false);
    expect(esClaveDeMaterial("registro-docente/tp/tp1/material/../x.pdf", "tp1")).toBe(false);
    expect(esClaveDeMaterial("registro-docente/tp/tp1/material/m1.exe", "tp1")).toBe(false);
    expect(() => claveDeMaterial("tp1", "m1", "text/html")).toThrow();
  });
  it("esClaveDeFotoTp ya no acepta una clave de material", () => {
    expect(esClaveDeFotoTp(claveDeMaterial("tp1", "m1", "image/jpeg"))).toBe(false);
    expect(esClaveDeFotoTp(claveDeFoto("tp1", "e1", "f1", "image/jpeg"))).toBe(true);
  });
});

describe("claves de subida de un TP de fotografía", () => {
  it("van bajo su propio prefijo, con la misma estructura que las fotos", () => {
    expect(PREFIJO_SUBIDAS_TP_FOTOGRAFIA).toBe("registro-docente/tp-subidas/");
    const k = claveDeSubidaFoto("tp1", "e1", "f1", "image/jpeg");
    expect(k).toBe("registro-docente/tp-subidas/tp1/e1/f1.jpg");
    expect(() => claveDeSubidaFoto("tp1", "e1", "f1", "text/html")).toThrow();
  });
  it("esClaveDeSubidaEntrega acepta la propia y rechaza lo ajeno", () => {
    const k = claveDeSubidaFoto("tp1", "e1", "f1", "image/png");
    expect(esClaveDeSubidaEntrega(k, "tp1", "e1")).toBe(true);
    expect(esClaveDeSubidaEntrega(k, "tp1", "e2")).toBe(false);
    expect(esClaveDeSubidaEntrega(k, "tp2", "e1")).toBe(false);
    // Una foto ya guardada (prefijo normal) no es una subida, y al revés.
    expect(esClaveDeSubidaEntrega(claveDeFoto("tp1", "e1", "f1", "image/png"), "tp1", "e1")).toBe(false);
    expect(esClaveDeEntrega(k, "tp1", "e1")).toBe(false);
    expect(esClaveDeSubidaEntrega("registro-docente/tp-subidas/tp1/e1/../x.jpg", "tp1", "e1")).toBe(false);
    expect(esClaveDeSubidaEntrega("registro-docente/tp-subidas/tp1/e1/sub/x.jpg", "tp1", "e1")).toBe(false);
    expect(esClaveDeSubidaEntrega("registro-docente/tp-subidas/tp1/e1/x.exe", "tp1", "e1")).toBe(false);
  });
  it("esClaveDeSubidaFotoTp sólo reconoce la forma de una subida", () => {
    expect(esClaveDeSubidaFotoTp(claveDeSubidaFoto("tp1", "e1", "f1", "image/webp"))).toBe(true);
    expect(esClaveDeSubidaFotoTp(claveDeFoto("tp1", "e1", "f1", "image/webp"))).toBe(false);
    expect(esClaveDeSubidaFotoTp("registro-docente/tp-subidas/tp1/x.jpg")).toBe(false);
    expect(esClaveDeSubidaFotoTp("registro-docente/tp-subidas/tp1/../e1/x.jpg")).toBe(false);
    expect(esClaveDeFotoTp(claveDeSubidaFoto("tp1", "e1", "f1", "image/jpeg"))).toBe(false);
  });
});

describe("leerTipoTp", () => {
  it("reconoce FOTOGRAFIA y cualquier otra cosa es ESCRITO", () => {
    expect(leerTipoTp("FOTOGRAFIA")).toBe("FOTOGRAFIA");
    expect(leerTipoTp("x")).toBe("ESCRITO");
    expect(leerTipoTp(null)).toBe("ESCRITO");
    expect(leerTipoTp(undefined)).toBe("ESCRITO");
  });
});
