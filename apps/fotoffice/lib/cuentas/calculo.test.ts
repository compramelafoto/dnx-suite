import { describe, expect, it } from "vitest";
import { baseDelReparto, efectoDelReparto, planDeSincronizacion, saldos, type Esperado } from "./calculo";

const M = 100; // un peso en centavos

describe("efectoDelReparto", () => {
  it("sin deuda: 50 % para la persona", () => {
    expect(efectoDelReparto(24_000 * M, 50, 0)).toMatchObject({ aPagarMinor: 12_000 * M, deudaMinor: 0 });
  });

  it("el estudio le debe 35.000: cobra el 100 % hasta saldar (ejemplo de Daniel)", () => {
    let deuda = 35_000 * M;
    const recibe: number[] = [];
    for (let i = 0; i < 4; i++) {
      const e = efectoDelReparto(24_000 * M, 50, deuda);
      recibe.push(e.aPagarMinor / M);
      deuda += e.deudaMinor;
    }
    expect(recibe).toEqual([24_000, 24_000, 23_000, 12_000]);
    expect(deuda).toBe(0);
  });

  it("ella le debe 35.000 al estudio: el estudio retiene su parte hasta saldar", () => {
    let deuda = -35_000 * M;
    const recibe: number[] = [];
    for (let i = 0; i < 4; i++) {
      const e = efectoDelReparto(24_000 * M, 50, deuda);
      recibe.push(e.aPagarMinor / M);
      deuda += e.deudaMinor;
    }
    expect(recibe).toEqual([0, 0, 1_000, 12_000]);
    expect(deuda).toBe(0);
  });
});

describe("baseDelReparto", () => {
  const productos = new Set(["vhs", "dvd"]);

  it("solo las grabaciones: deja afuera pendrive, cargos y opcionales", () => {
    const items = [
      { id: "a", productId: "vhs", nombre: "Digitalización de VHS", cantidad: 2, precioUnitario: 12000 },
      { id: "b", productId: "pen", nombre: "Pendrive 64 GB", cantidad: 1, precioUnitario: 35000 },
      { id: "cargo-x", productId: null, nombre: "Extensión", cantidad: 1, precioUnitario: 6000, origen: "digitalizacion:EXTENSION" },
      { id: "c", productId: "dvd", nombre: "DVD", cantidad: 1, precioUnitario: 12000, opcional: true },
    ];
    const r = baseDelReparto(items, productos, (24000 + 35000 + 6000) * M);
    expect(r.baseMinor).toBe(24_000 * M);
    expect(r.renglones).toHaveLength(1);
  });

  it("un renglón cargado a mano que dice digitalización también cuenta", () => {
    const items = [{ id: "a", productId: null, nombre: "Digitalización VHS (a mano)", cantidad: 1, precioUnitario: 12000 }];
    expect(baseDelReparto(items, productos, 12_000 * M).baseMinor).toBe(12_000 * M);
  });

  it("descuento del renglón y descuento global proporcional", () => {
    const items = [
      { id: "a", productId: "vhs", nombre: "VHS", cantidad: 2, precioUnitario: 12000, descuento: { tipo: "PORCENTAJE", valor: 10 } },
      { id: "b", productId: "pen", nombre: "Pendrive", cantidad: 1, precioUnitario: 21600 },
    ];
    // Renglones: 21.600 + 21.600 = 43.200; total cobrado 38.880 (10 % global): la base baja igual.
    expect(baseDelReparto(items, productos, 38_880 * M).baseMinor).toBe(19_440 * M);
  });
});

describe("planDeSincronizacion", () => {
  const rep = (id: string, dia: number, base = 24_000): Esperado => ({
    origenRef: `reparto:${id}`,
    fecha: new Date(Date.UTC(2026, 11, dia)),
    tipo: "REPARTO_PUNTO",
    descripcion: id,
    reparto: { baseMinor: base * M, porcentaje: 50 },
  });
  const vigente = (id: string, aPagar: number, deuda = 0) => ({ origenRef: `reparto:${id}`, aPagarMinor: aPagar * M, deudaMinor: deuda * M, huella: "R" });

  it("anota lo que falta por fecha, arrastrando la deuda", () => {
    const pasos = planDeSincronizacion([rep("b", 3), rep("a", 2)], new Set(), [], 20_000 * M);
    expect(pasos.map((p) => (p.accion === "ANOTAR" ? p.esperado.origenRef : ""))).toEqual(["reparto:a", "reparto:b"]);
    expect(saldos(pasos.map((p) => p.efecto))).toEqual({ aPagarMinor: 44_000 * M, deudaMinor: -20_000 * M });
  });

  it("es idempotente: lo anotado que sigue válido no se toca", () => {
    expect(planDeSincronizacion([rep("a", 2)], new Set(["reparto:a"]), [vigente("a", 12_000)], 0)).toEqual([]);
  });

  it("si cambia la regla (otro %), lo ya ganado no se recalcula", () => {
    const otroPorcentaje = { ...rep("a", 2), reparto: { baseMinor: 24_000 * M, porcentaje: 40 } };
    expect(planDeSincronizacion([otroPorcentaje], new Set(["reparto:a"]), [vigente("a", 12_000)], 0)).toEqual([]);
  });

  it("un pedido anulado se corrige con la contrapartida exacta y devuelve la deuda", () => {
    const pasos = planDeSincronizacion([], new Set(), [vigente("a", 24_000, -12_000)], 0);
    expect(pasos).toEqual([
      { accion: "CORREGIR", origenRef: "reparto:a", efecto: { aPagarMinor: -24_000 * M, deudaMinor: 12_000 * M }, motivo: expect.any(String) },
    ]);
  });

  it("corrige y anota otro en la misma pasada con la deuda ya devuelta", () => {
    const pasos = planDeSincronizacion([rep("b", 5)], new Set(), [vigente("a", 24_000, -12_000)], 0);
    expect(pasos.map((p) => p.accion)).toEqual(["CORREGIR", "ANOTAR"]);
    expect(pasos[1]!.efecto).toEqual({ aPagarMinor: 24_000 * M, deudaMinor: -12_000 * M });
  });

  it("lo corregido (huella null) se vuelve a anotar si vuelve a corresponder", () => {
    const anotados = [{ origenRef: "reparto:a", aPagarMinor: 0, deudaMinor: 0, huella: null }];
    expect(planDeSincronizacion([rep("a", 2)], new Set(["reparto:a"]), anotados, 0).map((p) => p.accion)).toEqual(["ANOTAR"]);
  });
});
