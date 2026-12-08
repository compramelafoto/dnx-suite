import { describe, expect, it } from "vitest";
import { dedicatoriasEntre, tituloDedicatoria, type GaleriaFestejo } from "./dedicatorias";

const xv: GaleriaFestejo = {
  id: "xv1", tipo: "XV", fechaEvento: "2025-03-08", fechaFestejo: "2025-03-08",
  nombres: "Lupe", revisar: false, historiasActivas: true,
};
const boda: GaleriaFestejo = {
  id: "b1", tipo: "BODA", fechaEvento: "2023-05-20", fechaFestejo: "2023-05-20",
  nombres: "Ana y Leo", revisar: false, historiasActivas: true,
};

describe("tituloDedicatoria", () => {
  it("XV hasta 20 es «Felices N», después «Feliz cumple»", () => {
    expect(tituloDedicatoria("XV", 1)).toBe("Felices 16");
    expect(tituloDedicatoria("XV", 5)).toBe("Felices 20");
    expect(tituloDedicatoria("XV", 6)).toBe("Feliz cumple");
  });
  it("BODA es aniversario", () => {
    expect(tituloDedicatoria("BODA", 3)).toBe("Feliz aniversario");
  });
});

describe("dedicatoriasEntre", () => {
  it("XV: 08/03/2026 «Felices 16» con nombres", () => {
    const r = dedicatoriasEntre([xv], "2026-03-01", "2026-03-10");
    expect(r).toEqual([
      { galeriaId: "xv1", motivo: "CUMPLE", anio: 2026, fecha: "2026-03-08", titulo: "Felices 16", texto: "Lupe" },
    ]);
  });
  it("XV 2031 es «Feliz cumple»", () => {
    const r = dedicatoriasEntre([xv], "2031-03-01", "2031-03-10");
    expect(r[0].titulo).toBe("Feliz cumple");
  });
  it("nada el mismo año del evento", () => {
    expect(dedicatoriasEntre([xv], "2025-03-01", "2025-03-31")).toEqual([]);
  });
  it("BODA: aniversario cada año", () => {
    const r = dedicatoriasEntre([boda], "2024-05-01", "2024-05-31");
    expect(r[0]).toMatchObject({ motivo: "ANIVERSARIO", anio: 2024, fecha: "2024-05-20", titulo: "Feliz aniversario" });
  });
  it("rango inclusivo y cruzando año", () => {
    const g = { ...boda, fechaFestejo: "2020-01-04", fechaEvento: "2020-01-04" };
    const h = { ...boda, id: "b2", fechaFestejo: "2020-12-28", fechaEvento: "2020-12-28" };
    const r = dedicatoriasEntre([g, h], "2026-12-28", "2027-01-04");
    expect(r.map((x) => x.fecha)).toEqual(["2026-12-28", "2027-01-04"]);
  });
  it("29/02 pasa al 28/02 en años no bisiestos", () => {
    const g = { ...boda, fechaFestejo: "2024-02-29", fechaEvento: "2024-02-29" };
    expect(dedicatoriasEntre([g], "2025-02-27", "2025-03-02")[0].fecha).toBe("2025-02-28");
    expect(dedicatoriasEntre([g], "2028-02-27", "2028-03-02")[0].fecha).toBe("2028-02-29");
  });
  it("excluye revisar e historiasActivas=false; nombres null", () => {
    const gs = [
      { ...boda, id: "a", revisar: true },
      { ...boda, id: "b", historiasActivas: false },
      { ...boda, id: "c", nombres: null },
    ];
    const r = dedicatoriasEntre(gs, "2024-05-01", "2024-05-31");
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ galeriaId: "c", texto: null });
  });
  it("XV del 31/12 que pasó la medianoche: el primer cumple es el 01/01 del año siguiente y cumple 16", () => {
    const g = { id: "g", tipo: "XV" as const, fechaEvento: "2025-12-31", fechaFestejo: "2026-01-01", nombres: "Luz", revisar: false, historiasActivas: true };
    expect(dedicatoriasEntre([g], "2025-12-25", "2026-01-10")).toEqual([]);
    expect(dedicatoriasEntre([g], "2026-12-25", "2027-01-10").map((d) => [d.fecha, d.titulo])).toEqual([["2027-01-01", "Felices 16"]]);
  });
});
