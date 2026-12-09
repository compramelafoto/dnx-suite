import { describe, expect, it } from "vitest";
import {
  AJUSTES_POR_DEFECTO,
  galeriaEntra,
  instanteART,
  ordenarGalerias,
  planificar,
  type GaleriaCandidata,
  type HistoriaExistente,
} from "./plan";

const AHORA = new Date("2026-12-08T09:00:00-03:00");
const DIA = 24 * 60 * 60 * 1000;

function galeria(id: string, extra: Partial<GaleriaCandidata> = {}): GaleriaCandidata {
  return {
    id,
    kind: "ENTREGA",
    status: "PUBLICADA",
    archivedAt: null,
    historiasActivas: true,
    fotosListas: 100,
    publishedAt: new Date(AHORA.getTime() - 5 * DIA),
    eventDate: new Date(AHORA.getTime() - 10 * DIA),
    ...extra,
  };
}

/** Fecha calendario en ART (YYYY-MM-DD) de un instante. */
function diaART(d: Date): string {
  return new Date(d.getTime() - 3 * 3600_000).toISOString().slice(0, 10);
}
function diasEntre(a: Date, b: Date): number {
  return Math.round((Date.parse(diaART(b)) - Date.parse(diaART(a))) / DIA);
}

describe("AJUSTES_POR_DEFECTO", () => {
  it("coincide con el plan", () => {
    expect(AJUSTES_POR_DEFECTO).toEqual({
      porDiaPorCuenta: 5,
      porEvento: 3,
      horarios: ["10:00", "12:00", "14:00", "17:00", "19:00", "21:00"],
    });
  });
});

describe("galeriaEntra", () => {
  it("exige al menos 51 fotos", () => {
    expect(galeriaEntra(galeria("a", { fotosListas: 50 }))).toBe(false);
    expect(galeriaEntra(galeria("a", { fotosListas: 51 }))).toBe(true);
  });
  it("rechaza apagadas, de selección, en borrador o archivadas", () => {
    expect(galeriaEntra(galeria("a", { historiasActivas: false }))).toBe(false);
    expect(galeriaEntra(galeria("a", { kind: "SELECCION" }))).toBe(false);
    expect(galeriaEntra(galeria("a", { kind: "OTRO" }))).toBe(false);
    expect(galeriaEntra(galeria("a", { status: "OTRO" }))).toBe(false);
    expect(galeriaEntra(galeria("a", { status: "BORRADOR" }))).toBe(false);
    expect(galeriaEntra(galeria("a", { archivedAt: new Date() }))).toBe(false);
  });
});

describe("ordenarGalerias", () => {
  it("las recientes primero y después por fecha de evento descendente", () => {
    const reciente = galeria("reciente");
    const proof2019 = galeria("proof2019", { eventDate: new Date("2019-05-01T12:00:00Z") });
    const proof2018 = galeria("proof2018", { eventDate: new Date("2018-05-01T12:00:00Z") });
    const orden = ordenarGalerias([proof2018, proof2019, reciente], AHORA).map((g) => g.id);
    expect(orden).toEqual(["reciente", "proof2019", "proof2018"]);
  });
});

describe("instanteART", () => {
  it("ART es UTC-3 fijo", () => {
    expect(instanteART("2026-12-08", "10:00").toISOString()).toBe("2026-12-08T13:00:00.000Z");
  });
});

describe("planificar", () => {
  const galerias = [galeria("A"), galeria("B"), galeria("C")];

  it("respeta tope diario, un lugar por horario, cuentas alternadas, separación y horizonte", () => {
    const plan = planificar({ ahora: AHORA, ajustes: AJUSTES_POR_DEFECTO, galerias, existentes: [] });
    expect(plan.length).toBe(9);

    const porDia = new Map<string, number>();
    const lugares = new Set<string>();
    for (const h of plan) {
      const k = `${h.cuenta}|${diaART(h.scheduleAt)}`;
      porDia.set(k, (porDia.get(k) ?? 0) + 1);
      const l = `${h.cuenta}|${h.scheduleAt.toISOString()}`;
      expect(lugares.has(l)).toBe(false);
      lugares.add(l);
      expect(h.scheduleAt.getTime()).toBeGreaterThan(AHORA.getTime());
      expect(h.scheduleAt.getTime()).toBeLessThanOrEqual(AHORA.getTime() + 7 * DIA);
      expect(h.formato).toBe("COLLAGE");
    }
    for (const n of porDia.values()) expect(n).toBeLessThanOrEqual(5);

    for (const g of galerias) {
      const hs = plan.filter((h) => h.galeriaId === g.id).sort((a, b) => a.ordinal - b.ordinal);
      expect(hs.map((h) => h.ordinal)).toEqual([1, 2, 3]);
      const cuentas = hs.map((h) => h.cuenta[0]).join("");
      expect(["EFE", "FEF"]).toContain(cuentas);
      expect(diasEntre(hs[0].scheduleAt, hs[1].scheduleAt)).toBeGreaterThanOrEqual(2);
      expect(diasEntre(hs[1].scheduleAt, hs[2].scheduleAt)).toBeGreaterThanOrEqual(2);
    }
  });

  it("es determinista", () => {
    const a = planificar({ ahora: AHORA, ajustes: AJUSTES_POR_DEFECTO, galerias, existentes: [] });
    const b = planificar({ ahora: AHORA, ajustes: AJUSTES_POR_DEFECTO, galerias, existentes: [] });
    expect(a).toEqual(b);
  });

  it("continúa desde las existentes: sólo el ordinal 3, 2 días o más después del 2", () => {
    const existentes: HistoriaExistente[] = [
      { galeriaId: "A", ordinal: 1, cuenta: "ESTUDIO", scheduleAt: instanteART("2026-12-08", "11:00"), motivo: "EVENTO", estado: "SACADA" },
      { galeriaId: "A", ordinal: 2, cuenta: "FOTOGRAFIA", scheduleAt: instanteART("2026-12-10", "11:00"), motivo: "EVENTO", estado: "PROGRAMADA" },
    ];
    const plan = planificar({ ahora: AHORA, ajustes: AJUSTES_POR_DEFECTO, galerias: [galeria("A")], existentes });
    expect(plan.length).toBe(1);
    expect(plan[0].ordinal).toBe(3);
    expect(diasEntre(existentes[1].scheduleAt, plan[0].scheduleAt)).toBeGreaterThanOrEqual(2);
  });

  it("las existentes ocupan lugares y cuentan para el tope diario", () => {
    const ajustes = { ...AJUSTES_POR_DEFECTO, porDiaPorCuenta: 1 };
    // Galería ajena (no candidata) ya ocupa el primer lugar de ESTUDIO hoy.
    const existentes: HistoriaExistente[] = [
      { galeriaId: "X", ordinal: 1, cuenta: "ESTUDIO", scheduleAt: instanteART("2026-12-08", ajustes.horarios[0] ?? "09:00"), motivo: "EVENTO", estado: "PROGRAMADA" },
    ];
    const plan = planificar({ ahora: AHORA, ajustes, galerias: [galeria("A")], existentes });
    const primera = plan.find((h) => h.ordinal === 1)!;
    expect(primera.cuenta).toBe("ESTUDIO");
    expect(diaART(primera.scheduleAt)).not.toBe("2026-12-08");
  });

  it("las dedicatorias no cuentan para ordinales ni separación, pero sí ocupan lugar y cupo", () => {
    const ajustes = { ...AJUSTES_POR_DEFECTO, porDiaPorCuenta: 1 };
    const existentes: HistoriaExistente[] = [
      // dedicatoria con ordinal = año: no debe frenar la cola del evento
      { galeriaId: "A", ordinal: 2026, motivo: "ANIVERSARIO", cuenta: "ESTUDIO", scheduleAt: instanteART("2026-12-08", "10:00"), estado: "PROGRAMADA" },
    ];
    const plan = planificar({ ahora: AHORA, ajustes, galerias: [galeria("A")], existentes });
    expect(plan.map((h) => h.ordinal)).toEqual([1, 2, 3]);
    // el cupo de ESTUDIO hoy (1) está usado por la dedicatoria; el ordinal 1 (ESTUDIO) no cae el 8
    const primera = plan.find((h) => h.ordinal === 1)!;
    expect(diaART(primera.scheduleAt)).not.toBe("2026-12-08");
  });

  it("alterna a partir de la cuenta de la última historia existente", () => {
    const existentes: HistoriaExistente[] = [
      { galeriaId: "A", ordinal: 1, cuenta: "FOTOGRAFIA", scheduleAt: instanteART("2026-12-08", "12:00"), motivo: "EVENTO", estado: "PUBLICADA" },
    ];
    // Índice 0 haría empezar en ESTUDIO; igual el ordinal 2 debe ser ESTUDIO y el 3 FOTOGRAFIA.
    const plan = planificar({ ahora: AHORA, ajustes: AJUSTES_POR_DEFECTO, galerias: [galeria("A")], existentes });
    expect(plan.map((h) => [h.ordinal, h.cuenta])).toEqual([[2, "ESTUDIO"], [3, "FOTOGRAFIA"]]);
  });

  it("sólo bloquea el lugar exacto (cuenta, instante) ocupado", () => {
    const existentes: HistoriaExistente[] = [
      { galeriaId: "X", ordinal: 1, cuenta: "ESTUDIO", scheduleAt: instanteART("2026-12-08", "10:00"), motivo: "EVENTO", estado: "PROGRAMADA" },
    ];
    const plan = planificar({ ahora: AHORA, ajustes: AJUSTES_POR_DEFECTO, galerias: [galeria("A")], existentes });
    // ahora = 09:00; el 10:00 de ESTUDIO está tomado, el 12:00 del mismo día está libre.
    expect(plan[0].cuenta).toBe("ESTUDIO");
    expect(plan[0].scheduleAt.toISOString()).toBe(instanteART("2026-12-08", "12:00").toISOString());
  });

  it("una galería que no entra no bloquea a las siguientes", () => {
    const ajustes = { ...AJUSTES_POR_DEFECTO, horarios: ["10:00"], porEvento: 3 };
    const ahora = new Date("2026-12-08T09:00:00-03:00");
    // Un solo horario por día: la galería 0 llena ESTUDIO (días 8,10,12 -> ord 1 y 3) y FOTOGRAFIA (ord 2);
    // la galería 1 con ordinal 1 en FOTOGRAFIA el 8 y sigue; todas deben recibir lo que quepa.
    const plan = planificar({ ahora, ajustes, galerias: [galeria("A"), galeria("B"), galeria("C")], existentes: [] });
    expect(plan.some((h) => h.galeriaId === "C")).toBe(true);
    const lugares = new Set(plan.map((h) => `${h.cuenta}|${h.scheduleAt.getTime()}`));
    expect(lugares.size).toBe(plan.length);
  });
});
