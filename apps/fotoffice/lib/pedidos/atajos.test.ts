import { describe, expect, it } from "vitest";
import { ATAJOS_PEDIDOS, atajoActivo, hrefDeAtajo } from "./atajos";

const sp = (q: string) => new URLSearchParams(q);

describe("atajos de la lista de Pedidos", () => {
  it("son los cuatro acordados, en orden", () => {
    expect(ATAJOS_PEDIDOS.map((a) => a.etiqueta)).toEqual(["Para entregar esta semana", "Con saldo", "Cuotas vencidas", "Todos"]);
  });

  it("arman la dirección de cada uno", () => {
    expect(hrefDeAtajo("semana")).toBe("/pedidos?fecha=esta-semana&pendiente=si");
    expect(hrefDeAtajo("saldo")).toBe("/pedidos?saldo=si");
    expect(hrefDeAtajo("vencidas")).toBe("/pedidos?vencidas=si");
    expect(hrefDeAtajo("todos")).toBe("/pedidos?limpio=1");
  });

  it("marca el activo cuando los filtros coinciden exactamente (sin importar el orden ni la búsqueda o el panel)", () => {
    expect(atajoActivo(sp("pendiente=si&fecha=esta-semana"))).toBe("semana");
    expect(atajoActivo(sp("saldo=si&q=nadia&ver=p1&pagina=2&orden=-evento&filas=50"))).toBe("saldo");
    expect(atajoActivo(sp("vencidas=si"))).toBe("vencidas");
  });

  it("«Todos» sin filtros; ninguno si hay otra combinación", () => {
    expect(atajoActivo(sp(""))).toBe("todos");
    expect(atajoActivo(sp("limpio=1"))).toBe("todos");
    expect(atajoActivo(sp("q=nadia"))).toBe("todos");
    expect(atajoActivo(sp("saldo=si&vencidas=si"))).toBeNull();
    expect(atajoActivo(sp("estado=EN_CURSO"))).toBeNull();
    expect(atajoActivo(sp("saldo=no"))).toBeNull();
  });
});
