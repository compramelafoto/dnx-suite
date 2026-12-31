import { describe, expect, it } from "vitest";
import { avisoDatosQueFaltan, datosQueFaltan, escritosQueValen, sinDatosDeToma } from "./ficha-toma";

describe("datosQueFaltan", () => {
  it("sin archivo o sin datos, faltan los tres", () => {
    expect(datosQueFaltan(null)).toEqual(["tiempo", "diafragma", "iso"]);
    expect(datosQueFaltan({ camara: "Nikon D850" })).toEqual(["tiempo", "diafragma", "iso"]);
  });
  it("sólo los que el archivo no trae, en orden", () => {
    expect(datosQueFaltan({ tiempo: "1/250 s", diafragma: "f/8" })).toEqual(["iso"]);
    expect(datosQueFaltan({ iso: 400 })).toEqual(["tiempo", "diafragma"]);
    expect(datosQueFaltan({ tiempo: "1/250 s", diafragma: "f/8", iso: 200 })).toEqual([]);
  });
  it("un texto vacío cuenta como que falta", () => {
    expect(datosQueFaltan({ tiempo: "", diafragma: "f/8", iso: 200 })).toEqual(["tiempo"]);
  });
});

describe("escritosQueValen", () => {
  it("lo que escribió el alumno sólo vale para los datos que faltan en el archivo", () => {
    expect(escritosQueValen({ tiempo: "1/250 s", diafragma: "f/8" }, { tiempo: "1/60", iso: " 400 " })).toEqual([
      { clave: "iso", etiqueta: "ISO", valor: "400" },
    ]);
  });
  it("sin archivo valen los tres; los vacíos no cuentan", () => {
    expect(escritosQueValen(null, { tiempo: "1/60", diafragma: " ", iso: "100" })).toEqual([
      { clave: "tiempo", etiqueta: "Tiempo de exposición", valor: "1/60" },
      { clave: "iso", etiqueta: "ISO", valor: "100" },
    ]);
    expect(escritosQueValen(null, null)).toEqual([]);
  });
});

describe("sinDatosDeToma", () => {
  it("mira los renglones que se muestran, no sólo si hay objeto", () => {
    expect(sinDatosDeToma(null, null)).toBe(true);
    // Un objeto que no produce ningún renglón (sólo ancho, sin alto) también es «sin datos».
    expect(sinDatosDeToma({ ancho: 4000 }, null)).toBe(true);
    expect(sinDatosDeToma({}, null)).toBe(true);
    expect(sinDatosDeToma({ camara: "Nikon D850" }, null)).toBe(false);
    expect(sinDatosDeToma(null, { iso: "400" })).toBe(false);
  });
});

describe("avisoDatosQueFaltan", () => {
  it("nombra lo que falta, en singular o plural", () => {
    expect(avisoDatosQueFaltan([])).toBeNull();
    expect(avisoDatosQueFaltan(["iso"])).toBe("Al archivo le falta el ISO. Si la consigna lo pide, escribilo.");
    expect(avisoDatosQueFaltan(["tiempo", "iso"])).toBe(
      "Al archivo le faltan el tiempo de exposición y el ISO. Si la consigna los pide, escribilos.",
    );
    expect(avisoDatosQueFaltan(["tiempo", "diafragma", "iso"])).toBe(
      "Esta foto no tiene los datos de toma. Si la consigna los pide, escribilos.",
    );
  });
});
