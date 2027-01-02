import { describe, expect, it } from "vitest";
import { cuotasReclamables, decidir, DIAS_DE_GRACIA, type CuotaParaCobrar, type PasoAnterior } from "./escalera";

const hoy = "2026-12-27";

const cuota = (id: string, dueDate: string, saldo = 150000, esCargo = false): CuotaParaCobrar => ({
  id,
  dueDate,
  saldo,
  esCargo,
});

const paso = (p: 1 | 2 | 3, extra: Partial<PasoAnterior> = {}): PasoAnterior => ({
  id: `cob${p}`,
  paso: p,
  vencimientoBase: "2026-12-01",
  estado: "ENVIADA",
  resueltaEn: "2026-12-20",
  avisoDaniel: false,
  ...extra,
});

const deuda = [cuota("a", "2026-12-01")];

describe("cuotasReclamables", () => {
  it("deja sólo las que tienen saldo, no son cargo y vencieron entre hace 90 días y hace 3", () => {
    const cuotas = [
      cuota("sinSaldo", "2026-12-01", 0),
      cuota("cargo", "2026-12-01", 100, true),
      cuota("hoy", "2026-12-27"),
      cuota("dia91", "2026-09-27"),
      cuota("dia90", "2026-09-28"),
      cuota("hace3", "2026-12-24"),
    ];
    expect(cuotasReclamables(cuotas, hoy).map((c) => c.id)).toEqual(["dia90", "hace3"]);
  });

  it("las ordena por vencimiento y desempata por id, sin tocar la lista original", () => {
    const cuotas = [cuota("c", "2026-12-20"), cuota("b", "2026-12-01"), cuota("a", "2026-12-01")];
    expect(cuotasReclamables(cuotas, hoy).map((c) => c.id)).toEqual(["a", "b", "c"]);
    expect(cuotas.map((c) => c.id)).toEqual(["c", "b", "a"]);
  });
});

describe("días de espera y fecha de retiro", () => {
  it("una cuota recién vencida espera DIAS_DE_GRACIA días antes del primer reclamo", () => {
    expect(DIAS_DE_GRACIA).toBe(3);
    const cuotas = [cuota("ayer", "2026-12-26"), cuota("hace2", "2026-12-25"), cuota("hace3", "2026-12-24")];
    expect(cuotasReclamables(cuotas, hoy).map((c) => c.id)).toEqual(["hace3"]);
  });

  it("con fecha de retiro, no se reclama antes de esa fecha más los días de espera", () => {
    const cuotas = [cuota("a", "2026-12-10")];
    expect(cuotasReclamables(cuotas, hoy, "2026-12-26")).toEqual([]);
    expect(cuotasReclamables(cuotas, hoy, "2026-12-24").map((c) => c.id)).toEqual(["a"]);
    // La escalera igual cuenta desde el vencimiento de la cuota.
    expect(decidir(cuotas, [], hoy, "2026-12-24")).toMatchObject({ accion: "PROPONER", vencimientoBase: "2026-12-10" });
    expect(decidir(cuotas, [], hoy, "2026-12-26")).toEqual({ accion: "NADA" });
  });
});

describe("decidir", () => {
  it("sin cuotas reclamables no hace nada", () => {
    expect(decidir([cuota("a", "2026-12-27")], [], hoy)).toEqual({ accion: "NADA" });
    expect(decidir([], [paso(3)], hoy)).toEqual({ accion: "NADA" });
  });

  it("propone el paso 1 a los 3 días del vencimiento", () => {
    expect(decidir([cuota("a", "2026-12-25")], [], hoy)).toEqual({ accion: "NADA" });
    expect(decidir([cuota("a", "2026-12-24")], [], hoy)).toEqual({
      accion: "PROPONER",
      paso: 1,
      vencimientoBase: "2026-12-24",
      cuotaIds: ["a"],
      montoArs: 150000,
    });
  });

  it("reclama la suma de los saldos, exacta en centavos, con la base más vieja", () => {
    const cuotas = [cuota("nueva", "2026-12-20", 50000), cuota("vieja", "2026-12-01", 100000.1)];
    expect(decidir(cuotas, [], hoy)).toEqual({
      accion: "PROPONER",
      paso: 1,
      vencimientoBase: "2026-12-01",
      cuotaIds: ["vieja", "nueva"],
      montoArs: 150000.1,
    });
  });

  it("no arrastra el error del flotante al sumar", () => {
    const cuotas = [cuota("a", "2026-12-01", 0.1), cuota("b", "2026-12-02", 0.2)];
    expect(decidir(cuotas, [], hoy)).toMatchObject({ montoArs: 0.3 });
  });

  it("una cuota de hace 100 días no define la base", () => {
    const cuotas = [cuota("vieja", "2026-09-18"), cuota("reciente", "2026-12-17")];
    expect(decidir(cuotas, [], hoy)).toMatchObject({
      vencimientoBase: "2026-12-17",
      cuotaIds: ["reciente"],
      montoArs: 150000,
    });
  });

  it("con un pendiente de la misma base no hace nada, aunque tocara otro paso", () => {
    expect(decidir(deuda, [paso(1, { estado: "PENDIENTE", resueltaEn: null })], hoy)).toEqual({ accion: "NADA" });
    const historial = [paso(1), paso(2, { estado: "PENDIENTE", resueltaEn: null })];
    expect(decidir(deuda, historial, hoy)).toEqual({ accion: "NADA" });
  });

  it.each(["ENVIADA", "DESCARTADA", "VENCIDA"])("paso 1 %s: el paso 2 sale recién a los 7 días", (estado) => {
    expect(decidir(deuda, [paso(1, { estado, resueltaEn: "2026-12-21" })], hoy)).toEqual({ accion: "NADA" });
    expect(decidir(deuda, [paso(1, { estado, resueltaEn: "2026-12-20" })], hoy)).toMatchObject({
      accion: "PROPONER",
      paso: 2,
      vencimientoBase: "2026-12-01",
    });
  });

  it("después del paso 2 sale el 3, sin importar el orden del historial", () => {
    const historial = [paso(2), paso(1, { resueltaEn: "2026-12-10" })];
    expect(decidir(deuda, historial, hoy)).toMatchObject({ accion: "PROPONER", paso: 3 });
  });

  it("7 días después del paso 3 avisa a Daniel una sola vez", () => {
    expect(decidir(deuda, [paso(3, { resueltaEn: "2026-12-21" })], hoy)).toEqual({ accion: "NADA" });
    expect(decidir(deuda, [paso(3)], hoy)).toEqual({ accion: "AVISAR_DANIEL", cobranzaId: "cob3" });
    expect(decidir(deuda, [paso(3, { avisoDaniel: true })], hoy)).toEqual({ accion: "NADA" });
  });

  it("los pasos de otra base no cuentan: se empieza de nuevo", () => {
    const historial = [
      paso(2, { vencimientoBase: "2026-10-01" }),
      paso(3, { vencimientoBase: "2026-11-01", estado: "PENDIENTE", resueltaEn: null }),
    ];
    expect(decidir(deuda, historial, hoy)).toMatchObject({ accion: "PROPONER", paso: 1 });
  });

  it("un paso PAGADA no cuenta como resuelto", () => {
    expect(decidir(deuda, [paso(1, { estado: "PAGADA" })], hoy)).toMatchObject({ accion: "PROPONER", paso: 1 });
    const historial = [paso(1), paso(2, { estado: "PAGADA", resueltaEn: "2026-12-26" })];
    expect(decidir(deuda, historial, hoy)).toMatchObject({ accion: "PROPONER", paso: 2 });
  });
});
