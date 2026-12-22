import { describe, expect, it } from "vitest";
import { agrupar, textoCuota, type ItemMiDia } from "./vista";

const HOY = "2026-12-22";

const item = (id: string, vence: string, titulo = id): ItemMiDia => ({
  tipo: "TAREA", id, titulo, detalle: null, vence, enlace: null, obligatoria: false, puedeNoAplica: true,
});

describe("agrupar", () => {
  it("separa atrasadas, hoy y semana, y deja afuera lo que vence después de hoy + 7", () => {
    const g = agrupar([item("d30", "2026-12-30"), item("d29", "2026-12-29"), item("d22", "2026-12-22"), item("d21", "2026-12-21")], HOY);
    expect(g.atrasadas.map((i) => i.id)).toEqual(["d21"]);
    expect(g.hoy.map((i) => i.id)).toEqual(["d22"]);
    expect(g.semana.map((i) => i.id)).toEqual(["d29"]);
  });

  it("ordena cada grupo por vencimiento y después por título", () => {
    const g = agrupar(
      [item("c", "2026-12-20", "Zeta"), item("b", "2026-12-20", "Árbol"), item("a", "2026-12-19", "Zeta"), item("e", "2026-12-24", "A"), item("d", "2026-12-23", "B")],
      HOY,
    );
    expect(g.atrasadas.map((i) => i.id)).toEqual(["a", "b", "c"]);
    expect(g.semana.map((i) => i.id)).toEqual(["d", "e"]);
  });

  it("no cambia la lista que recibe", () => {
    const items = [item("b", "2026-12-21"), item("a", "2026-12-20")];
    agrupar(items, HOY);
    expect(items.map((i) => i.id)).toEqual(["b", "a"]);
  });
});

describe("textoCuota", () => {
  const cuota = (vence: string, saldo = 250_000) => textoCuota({ numero: 2, total: 3, cliente: "Martina", saldo, vence, hoy: HOY });

  it("vence hoy", () => {
    expect(cuota("2026-12-22")).toBe("Cuota 2 de 3 de Martina, $250.000, vence hoy");
  });
  it("venció", () => {
    expect(cuota("2026-12-18")).toBe("Cuota 2 de 3 de Martina, $250.000, venció el 18/12");
  });
  it("vence más adelante", () => {
    expect(cuota("2026-12-30")).toBe("Cuota 2 de 3 de Martina, $250.000, vence el 30/12");
  });
  it("escribe el dinero con punto de miles y sin decimales", () => {
    expect(cuota("2026-12-22", 1500)).toContain("$1.500,");
    expect(cuota("2026-12-22", 1_083_333.33)).toContain("$1.083.333,");
  });
});
