import { describe, expect, it } from "vitest";
import { alLiberarPorTiempo, alSoltar, alTomarDisponible } from "../reglas";
import { clasificarSistema, mesVecino, rangoDelMes, resumirVentas } from "./mis-ventas";

const AHORA = new Date("2026-12-21T15:00:00.000Z");
const { desde, hasta } = rangoDelMes("2026-12", AHORA);
const d = (iso: string) => new Date(iso);

describe("rangoDelMes", () => {
  it("el mes en hora argentina (00:00 del día 1 = 03:00 UTC)", () => {
    expect(rangoDelMes("2026-12", AHORA)).toEqual({ mes: "2026-12", desde: d("2026-12-01T03:00:00.000Z"), hasta: d("2027-01-01T03:00:00.000Z") });
  });
  it("sin mes o con uno inventado: el mes actual en Argentina", () => {
    expect(rangoDelMes(undefined, AHORA).mes).toBe("2026-12");
    expect(rangoDelMes("2026-13", AHORA).mes).toBe("2026-12");
    expect(rangoDelMes("hola", AHORA).mes).toBe("2026-12");
    // 1/1 a las 01:00 UTC todavía es 31/12 en Argentina.
    expect(rangoDelMes(undefined, d("2027-01-01T01:00:00.000Z")).mes).toBe("2026-12");
  });
  it("mes anterior y siguiente", () => {
    expect(mesVecino("2026-12", 1)).toBe("2027-01");
    expect(mesVecino("2026-01", -1)).toBe("2025-12");
  });
});

describe("clasificarSistema", () => {
  it("reconoce los textos que escriben las reglas (y no el soltar a mano ni el tomar común)", () => {
    const toma = alTomarDisponible({ estado: "HUMANO", asignadoUserId: null, botPausadoHasta: null, ultimoEntranteEn: null, motivoPase: "EVENTO" }, 2, "Ana", AHORA, () => "");
    expect("sistema" in toma && toma.sistema ? clasificarSistema(toma.sistema.texto) : null).toBe("toma");
    expect(clasificarSistema(alLiberarPorTiempo("Ana").sistema!.texto)).toBe("liberacion");
    expect(clasificarSistema(alSoltar(2, "Ana").sistema!.texto)).toBeNull();
    expect(clasificarSistema("Ana tomó el chat")).toBeNull();
    expect(clasificarSistema(null)).toBeNull();
  });
});

describe("resumirVentas", () => {
  const nombres = new Map([
    [2, "Ana"],
    [3, "Leo"],
  ]);
  it("dos personas; la cancelada no suma y la comisión es el 10 % del total", () => {
    const filas = resumirVentas({
      tomas: [
        { userId: 2, fecha: d("2026-12-02T12:00:00Z") },
        { userId: 2, fecha: d("2026-12-03T12:00:00Z") },
        { userId: 3, fecha: d("2026-12-04T12:00:00Z") },
        { userId: 3, fecha: d("2026-11-30T12:00:00Z") }, // otro mes
      ],
      liberaciones: [{ userId: 3, fecha: d("2026-12-05T12:00:00Z") }],
      pedidos: [
        { vendedorUserId: 2, totalMinor: 75_000_000, primerCobro: d("2026-12-10T12:00:00Z"), cancelado: false },
        { vendedorUserId: 3, totalMinor: 85_000_000, primerCobro: d("2026-12-11T12:00:00Z"), cancelado: true },
        { vendedorUserId: 3, totalMinor: 50_000_000, primerCobro: d("2026-12-12T12:00:00Z"), cancelado: false },
        { vendedorUserId: 2, totalMinor: 10_000_000, primerCobro: d("2026-11-10T12:00:00Z"), cancelado: false }, // señada otro mes
        { vendedorUserId: 2, totalMinor: 10_000_000, primerCobro: null, cancelado: false }, // sin seña
      ],
      pct: 10,
      desde,
      hasta,
      nombres,
    });
    expect(filas).toEqual([
      { userId: 2, nombre: "Ana", tomadas: 2, liberadas: 0, senadas: 1, vendidoMinor: 75_000_000, comisionMinor: 7_500_000 },
      { userId: 3, nombre: "Leo", tomadas: 1, liberadas: 1, senadas: 1, vendidoMinor: 50_000_000, comisionMinor: 5_000_000 },
    ]);
  });

  it("quien no está en el mapa de nombres igual aparece; con 0 % no hay comisión", () => {
    const filas = resumirVentas({
      tomas: [],
      liberaciones: [],
      pedidos: [{ vendedorUserId: 9, totalMinor: 1_000_000, primerCobro: d("2026-12-10T12:00:00Z"), cancelado: false }],
      pct: 0,
      desde,
      hasta,
      nombres,
    });
    expect(filas).toEqual([{ userId: 9, nombre: "Otra persona", tomadas: 0, liberadas: 0, senadas: 1, vendidoMinor: 1_000_000, comisionMinor: 0 }]);
  });

  it("`incluir` suma filas en cero para las personas pedidas", () => {
    expect(resumirVentas({ tomas: [], liberaciones: [], pedidos: [], pct: 10, desde, hasta, nombres, incluir: [3] })).toEqual([
      { userId: 3, nombre: "Leo", tomadas: 0, liberadas: 0, senadas: 0, vendidoMinor: 0, comisionMinor: 0 },
    ]);
  });
});
