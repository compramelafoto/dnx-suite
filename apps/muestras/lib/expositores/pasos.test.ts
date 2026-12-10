import { describe, expect, it } from "vitest";
import { fichaCompleta, pasosDeObra, resumenDeObras, textoCargadas, textoFaltaEnviar } from "./pasos";

const completa = {
  status: "DRAFT", imageUrl: "https://r2/muestras/7/a.webp", title: "Río quieto", year: 2024, technique: "Giclée sobre papel algodón",
  imageWidthCm: 40, imageHeightCm: 60, frameWidthCm: 50, frameHeightCm: 70,
  edition: "OPEN", editionNumber: null, editionSize: null, statement: null, forSale: false, priceArs: null, hangingNotes: null,
  original: { nombre: "rio.tif", bytes: 1000 },
};
const vacia = {
  ...completa, imageUrl: null, title: "", year: null, technique: null,
  imageWidthCm: null, imageHeightCm: null, frameWidthCm: null, frameHeightCm: null, edition: null, original: null,
};
const hechos = (w: Parameters<typeof pasosDeObra>[0]) => pasosDeObra(w, new Date("2026-12-10T12:00:00Z")).map((p) => [p.clave, p.hecho]);

describe("pasos de una obra", () => {
  it("una obra nueva no tiene nada hecho", () => {
    expect(hechos(vacia)).toEqual([["foto", false], ["titulo", false], ["original", false], ["ficha", false], ["enviada", false]]);
  });
  it("completa pero sin enviar", () => {
    expect(hechos(completa)).toEqual([["foto", true], ["titulo", true], ["original", true], ["ficha", true], ["enviada", false]]);
  });
  it("enviada o aprobada cuenta como enviada; con cambios pedidos, no", () => {
    expect(hechos({ ...completa, status: "SUBMITTED" }).at(-1)).toEqual(["enviada", true]);
    expect(hechos({ ...completa, status: "APPROVED" }).at(-1)).toEqual(["enviada", true]);
    expect(hechos({ ...completa, status: "CHANGES_REQUESTED" }).at(-1)).toEqual(["enviada", false]);
  });
  it("un título de puros espacios no cuenta", () => {
    expect(hechos({ ...completa, title: "   " })[1]).toEqual(["titulo", false]);
  });
  it("si no se pudo averiguar el original, no se tilda", () => {
    expect(hechos({ ...completa, original: undefined })[2]).toEqual(["original", false]);
  });
});

describe("datos de la ficha", () => {
  it("no dependen de la foto ni del título", () => {
    expect(fichaCompleta({ ...completa, imageUrl: null, title: "" })).toBe(true);
  });
  it("faltan si falta cualquier dato que se exige al enviar", () => {
    expect(fichaCompleta({ ...completa, year: null })).toBe(false);
    expect(fichaCompleta({ ...completa, technique: null })).toBe(false);
    expect(fichaCompleta({ ...completa, frameHeightCm: null })).toBe(false);
    expect(fichaCompleta({ ...completa, edition: null })).toBe(false);
    expect(fichaCompleta({ ...completa, edition: "LIMITED" })).toBe(false);
    expect(fichaCompleta({ ...completa, edition: "LIMITED", editionNumber: 1, editionSize: 5 })).toBe(true);
    expect(fichaCompleta({ ...completa, forSale: true })).toBe(false);
    expect(fichaCompleta({ ...completa, forSale: true, priceArs: 120000 })).toBe(true);
  });
});

describe("resumen de mis obras", () => {
  it("cuenta cargadas, enviadas, sin enviar y sin original", () => {
    expect(resumenDeObras([
      { status: "DRAFT", original: null },
      { status: "CHANGES_REQUESTED", original: { bytes: 1 } },
      { status: "SUBMITTED", original: null },
      { status: "APPROVED", original: undefined },
      { status: "REMOVED", original: null },
    ])).toEqual({ cargadas: 4, enviadas: 2, sinEnviar: 2, sinOriginal: 2 });
  });
  it("sin obras", () => expect(resumenDeObras([])).toEqual({ cargadas: 0, enviadas: 0, sinEnviar: 0, sinOriginal: 0 }));
  it("textos", () => {
    expect(textoCargadas(1, 4)).toBe("Cargaste 1 de 4");
    expect(textoCargadas(1, null)).toBe("Cargaste 1 obra");
    expect(textoCargadas(3, null)).toBe("Cargaste 3 obras");
    expect(textoFaltaEnviar(0)).toBeNull();
    expect(textoFaltaEnviar(1)).toBe("Te falta enviar 1 obra a la organización.");
    expect(textoFaltaEnviar(2)).toBe("Te falta enviar 2 obras a la organización.");
  });
});
