import { describe, expect, it } from "vitest";
import { decidir, type CasoSeguimiento, type PasoAnterior } from "./escalera";

const hoy = "2027-01-10";

const caso = (extra: Partial<CasoSeguimiento> = {}): CasoSeguimiento => ({
  versionId: "v1",
  enviadoEl: "2027-01-01",
  primeraVista: null,
  respondioDespues: false,
  ...extra,
});

const paso = (p: 1 | 2 | 3, extra: Partial<PasoAnterior> = {}): PasoAnterior => ({
  id: `seg${p}`,
  versionId: "v1",
  paso: p,
  estado: "ENVIADA",
  resueltaEn: "2027-01-01",
  ...extra,
});

const NADA = { accion: "NADA" };
const proponer = (p: 1 | 2 | 3) => ({ accion: "PROPONER", paso: p });

describe("decidir: paso 1", () => {
  it("visto hace 2 días toca; visto ayer no", () => {
    expect(decidir(caso({ primeraVista: "2027-01-08" }), [], hoy)).toEqual(proponer(1));
    expect(decidir(caso({ primeraVista: "2027-01-09" }), [], hoy)).toEqual(NADA);
  });

  it("sin vista, a los 3 días del envío", () => {
    expect(decidir(caso({ enviadoEl: "2027-01-07" }), [], hoy)).toEqual(proponer(1));
    expect(decidir(caso({ enviadoEl: "2027-01-08" }), [], hoy)).toEqual(NADA);
  });
});

describe("decidir: cortes", () => {
  it("si el cliente respondió no hace nada", () => {
    expect(decidir(caso({ respondioDespues: true }), [], hoy)).toEqual(NADA);
    expect(decidir(caso({ respondioDespues: true }), [paso(1)], hoy)).toEqual(NADA);
    expect(decidir(caso({ respondioDespues: true }), [paso(2)], hoy)).toEqual(NADA);
  });

  it("con un PENDIENTE de la misma versión no hace nada", () => {
    expect(decidir(caso(), [paso(1, { estado: "PENDIENTE", resueltaEn: null })], hoy)).toEqual(NADA);
    expect(decidir(caso(), [paso(1), paso(2, { estado: "PENDIENTE", resueltaEn: null })], hoy)).toEqual(NADA);
  });
});

describe("decidir: pasos 2 y 3", () => {
  it.each(["ENVIADA", "DESCARTADA", "VENCIDA"])("paso 1 %s: el 2 toca a los 4 días", (estado) => {
    expect(decidir(caso(), [paso(1, { estado, resueltaEn: "2027-01-06" })], hoy)).toEqual(proponer(2));
    expect(decidir(caso(), [paso(1, { estado, resueltaEn: "2027-01-07" })], hoy)).toEqual(NADA);
  });

  it("el 3 toca a los 7 días de resuelto el 2", () => {
    expect(decidir(caso(), [paso(1), paso(2, { resueltaEn: "2027-01-03" })], hoy)).toEqual(proponer(3));
    expect(decidir(caso(), [paso(1), paso(2, { resueltaEn: "2027-01-04" })], hoy)).toEqual(NADA);
  });

  it("el 3 pospuesto vuelve a los 7 días", () => {
    const pospuesto = (resueltaEn: string) => [paso(1), paso(2), paso(3, { estado: "POSPUESTA", resueltaEn })];
    expect(decidir(caso(), pospuesto("2027-01-03"), hoy)).toEqual(proponer(3));
    expect(decidir(caso(), pospuesto("2027-01-04"), hoy)).toEqual(NADA);
  });

  it("el 3 vencido sin decisión vuelve a los 7 días", () => {
    const vencido = (resueltaEn: string) => [paso(1), paso(2), paso(3, { estado: "VENCIDA", resueltaEn })];
    expect(decidir(caso(), vencido("2027-01-03"), hoy)).toEqual(proponer(3));
    expect(decidir(caso(), vencido("2027-01-04"), hoy)).toEqual(NADA);
  });

  it.each(["DESCARTADA", "ENVIADA"])("el 3 %s corta la escalera", (estado) => {
    expect(decidir(caso(), [paso(1), paso(2), paso(3, { estado })], hoy)).toEqual(NADA);
  });

  it("entre varios pasos 3 cuenta el resuelto más tarde", () => {
    const historial = [
      paso(3, { id: "a", estado: "POSPUESTA", resueltaEn: "2027-01-01" }),
      paso(3, { id: "b", estado: "POSPUESTA", resueltaEn: "2027-01-05" }),
    ];
    expect(decidir(caso(), historial, hoy)).toEqual(NADA);
  });

  it("PERDIDA corta para siempre", () => {
    const historial = [paso(1), paso(2), paso(3, { estado: "PERDIDA", resueltaEn: "2027-01-01" })];
    expect(decidir(caso(), historial, hoy)).toEqual(NADA);
    expect(decidir(caso(), historial, "2028-01-10")).toEqual(NADA);
  });
});

describe("decidir: qué historial cuenta", () => {
  it("el de otra versión no: la nueva arranca en el paso 1 desde su envío", () => {
    const viejo = [
      paso(1),
      paso(2),
      paso(3, { estado: "PERDIDA" }),
      paso(1, { estado: "PENDIENTE", resueltaEn: null }),
    ];
    expect(decidir(caso({ versionId: "v2", enviadoEl: "2027-01-07" }), viejo, hoy)).toEqual(proponer(1));
    expect(decidir(caso({ versionId: "v2", enviadoEl: "2027-01-08" }), viejo, hoy)).toEqual(NADA);
  });

  it("YA_NO_HACE_FALTA no cuenta como resuelto", () => {
    const sinVigencia = paso(1, { estado: "YA_NO_HACE_FALTA", resueltaEn: "2027-01-01" });
    expect(decidir(caso(), [sinVigencia], hoy)).toEqual(proponer(1));
    expect(decidir(caso(), [paso(1), paso(2, { estado: "YA_NO_HACE_FALTA" })], hoy)).toEqual(proponer(2));
  });
});
